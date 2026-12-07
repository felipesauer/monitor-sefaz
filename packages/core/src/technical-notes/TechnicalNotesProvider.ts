import { DocumentType } from '@monitor-sefaz/catalog';
import { backoffMs, defaultSleeper, type Sleeper } from '../domain/retry.js';
import {
  parseSvrsTechnicalNotes,
  parseTechnicalNotes,
  type ParsedTechnicalNote,
  type TechnicalNote,
} from './TechnicalNotesParser.js';

/** URL da lista de Notas Técnicas da NF-e/NFC-e (produção). */
export const TECHNICAL_NOTES_URL =
  'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=04BIflQt1aY=';

const CTE_PORTAL_BASE = 'https://www.cte.fazenda.gov.br/portal/';

/** Uma lista de NTs: onde buscar, como ler e de que documento é cada nota. */
export interface TechnicalNotesSource {
  /** Rótulo para logs. */
  readonly name: string;
  readonly url: string;
  readonly parse: (html: string) => ParsedTechnicalNote[];
  /** Documento da nota; `null` descarta a nota (ela é de outra lista). */
  readonly documentOf: (note: ParsedTechnicalNote) => DocumentType | null;
}

/**
 * A lista do portal do CT-e é compartilhada: traz as NTs do CT-e, do BP-e e
 * algumas do MDF-e. O título diz de qual é ("Nota Técnica BP-e 2026.006");
 * sem sigla no título, a NT é do CT-e (as antigas, de antes do BP-e). As do
 * MDF-e saem (`null`): elas também estão na lista do SVRS, a casa do MDF-e, e
 * apareceriam duas vezes.
 */
export function ctePortalDocumentOf(note: ParsedTechnicalNote): DocumentType | null {
  if (/\bBP-?e\b/i.test(note.title)) return DocumentType.BPe;
  if (/\bMDF-?e\b/i.test(note.title)) return null;
  return DocumentType.CTe;
}

const fixed =
  (document: DocumentType) =>
  (_note: ParsedTechnicalNote): DocumentType =>
    document;

/**
 * As listas oficiais de NTs de cada documento do catálogo. A NFC-e não tem lista
 * própria: as NTs dela saem na da NF-e. A NF-e ABI, a NFAg e a NFGas têm listas
 * no portal da NF-e, mas não são documentos do monitor.
 */
export const TECHNICAL_NOTES_SOURCES: readonly TechnicalNotesSource[] = [
  {
    name: 'nfe',
    url: TECHNICAL_NOTES_URL,
    parse: (html) => parseTechnicalNotes(html),
    documentOf: fixed(DocumentType.NFe),
  },
  {
    name: 'nf3e',
    url: 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=v5k1Ww0z+Sw=',
    parse: (html) => parseTechnicalNotes(html),
    documentOf: fixed(DocumentType.NF3e),
  },
  {
    name: 'nfcom',
    url: 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=pOpc8eWvlKc=',
    parse: (html) => parseTechnicalNotes(html),
    documentOf: fixed(DocumentType.NFCom),
  },
  {
    name: 'cte',
    url: `${CTE_PORTAL_BASE}listaConteudo.aspx?tipoConteudo=Y0nErnoZpsg=`,
    parse: (html) => parseTechnicalNotes(html, CTE_PORTAL_BASE),
    documentOf: ctePortalDocumentOf,
  },
  {
    name: 'mdfe',
    url: 'https://dfe-portal.svrs.rs.gov.br/Mdfe/Documentos',
    parse: parseSvrsTechnicalNotes,
    documentOf: fixed(DocumentType.MDFe),
  },
  {
    name: 'dce',
    url: 'https://dfe-portal.svrs.rs.gov.br/Dce/Documentos',
    parse: parseSvrsTechnicalNotes,
    documentOf: fixed(DocumentType.DCe),
  },
];

/** Transporte HTTP injetável (axios no Node, fetch no Worker); devolve HTML. */
export interface TechnicalNotesFetcher {
  (url: string): Promise<string>;
}

/** Resultado da coleta: as notas e as fontes que falharam (as demais seguem). */
export interface TechnicalNotesResult {
  readonly notes: TechnicalNote[];
  /** Documentos cuja lista foi lida nesta coleta. */
  readonly documents: DocumentType[];
  /** Fontes que falharam, com o motivo, para o log. */
  readonly failures: { readonly source: string; readonly error: string }[];
}

/**
 * Cliente das listas de Notas Técnicas. Mesma estratégia das demais fontes ao
 * vivo: transporte injetado + retry com backoff, e as listas em paralelo. Uma
 * lista que falha não derruba as outras; se TODAS falharem, LANÇA (o collector
 * então pula sem publicar uma lista vazia por engano).
 */
export class TechnicalNotesProvider {
  constructor(
    private readonly fetcher: TechnicalNotesFetcher,
    private readonly sleep: Sleeper = defaultSleeper,
    private readonly random: () => number = Math.random,
    private readonly sources: readonly TechnicalNotesSource[] = TECHNICAL_NOTES_SOURCES
  ) {}

  /** Todas as notas das listas que responderam. */
  public async fetch(attempts = 3): Promise<TechnicalNote[]> {
    return (await this.fetchWithDiagnostics(attempts)).notes;
  }

  public async fetchWithDiagnostics(attempts = 3): Promise<TechnicalNotesResult> {
    const settled = await Promise.allSettled(
      this.sources.map((source) => this.fetchSource(source, attempts))
    );

    const notes: TechnicalNote[] = [];
    const documents = new Set<DocumentType>();
    const failures: { source: string; error: string }[] = [];
    const seen = new Set<string>();
    let lastError: unknown;

    for (const [i, result] of settled.entries()) {
      const source = this.sources[i]!;
      if (result.status === 'rejected') {
        lastError = result.reason;
        failures.push({
          source: source.name,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
        continue;
      }
      for (const parsed of result.value) {
        const document = source.documentOf(parsed);
        if (document === null) continue;
        const note: TechnicalNote = { ...parsed, document };
        documents.add(note.document);
        const key = `${note.document}|${note.title}|${note.link ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        notes.push(note);
      }
    }

    if (notes.length === 0) {
      throw lastError instanceof Error
        ? lastError
        : new Error('nenhuma lista de notas técnicas respondeu');
    }
    return { notes, documents: [...documents], failures };
  }

  private async fetchSource(
    source: TechnicalNotesSource,
    attempts: number
  ): Promise<ParsedTechnicalNote[]> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const notes = source.parse(await this.fetcher(source.url));
        if (notes.length > 0) {
          return notes;
        }
        lastError = new Error(`lista de notas técnicas vazia (${source.name})`);
      } catch (err) {
        lastError = err;
      }
      if (attempt < attempts) {
        await this.sleep(backoffMs(attempt, this.random));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
