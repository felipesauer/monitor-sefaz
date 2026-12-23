import { extractTextItems, getDocumentProxy } from 'unpdf';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  isPortalFileLink,
  isTaxReform,
  isSchemaPackage,
  latestNotes,
  newsSortKey,
  NOTE_DATES_MAX_AGE_MS,
  type DeadlineDTO,
  type NewsFileDTO,
  type NewsItemDTO,
  type NoteContentDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import { IMAGE_ONLY, readActContent } from './actContent.js';
import { ACTS_LABEL } from './newsSources.js';
import { readNoteContent } from './noteContent.js';
import type { PdfDownload } from './pdfCopies.js';
import {
  center,
  historyPages,
  isStruck,
  readHistoryTable,
  readRuledRows,
  SAME_ROW,
  type Cell,
  type Rule,
} from './noteTable.js';
import { readRules } from './pdfRules.js';

/**
 * Documentos com o PDF lido inteiro: datas, o que muda, eventos e rejeições, em todas as
 * versões. Dos outros sai só a tabela de datas da versão mais nova de cada NT: guardar o
 * conteúdo de todas mais que dobraria o `news.json`, que toda página do site baixa.
 */
const FULL_CONTENT_DOCUMENTS: readonly DocumentType[] = [DocumentType.BPe];

/** Tabela maior que isso não é um histórico de versões (a maior lida até hoje tem 27). */
const MAX_ROLLOUT_ROWS = 60;

/**
 * PDFs lidos por rodada; o resto fica para as próximas. A primeira carga de todos os
 * documentos leva umas 5 rodadas (a leitura acompanha a busca, de hora em hora).
 */
export const MAX_ROLLOUT_DOWNLOADS = 8;

/** Tempo para os PDFs de uma rodada, que divide 15 minutos com o resto da coleta. */
export const ROLLOUT_BUDGET_MS = 120_000;

/** Falhas seguidas que encerram a leitura num portal: ele provavelmente caiu. */
const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Quantas vezes o PDF de uma publicação é tentado. Um link quebrado, que não é
 * PDF ou que o leitor não entende voltaria ao topo da fila em toda rodada e,
 * com três assim, travaria a leitura de todos os outros. Erro de rede não conta
 * (ver `isNetworkError`): só gasta tentativa a resposta que chegou e não serve.
 */
export const MAX_NOTE_ATTEMPTS = 5;

/** Códigos de erro de quem não chegou a falar com o portal. */
const NETWORK_ERROR_CODES = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ERR_NETWORK',
  'ETIMEDOUT',
]);

/**
 * O portal não respondeu: timeout, conexão recusada ou rede inalcançável. Os
 * hosts federais (portal do CT-e, da NF-e, Receita) somem assim do runner do
 * Actions em boa parte das rodadas, e respondem do Brasil em menos de 1 s. Isso
 * não diz nada do PDF, então não gasta tentativa; o freio de três falhas
 * seguidas de um portal por rodada continua valendo.
 */
export function isNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { code, errors } = err as { code?: unknown; errors?: unknown };
  if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return true;
  // IPv4 e IPv6 tentados juntos: o Node junta as duas falhas num AggregateError.
  return Array.isArray(errors) && errors.length > 0 && errors.every(isNetworkError);
}

/** Uma célula de data, como as NTs escrevem. */
const DATE_CELL =
  /^at[ée]$|^(?:at[ée] )?\d{1,2}(?:\/\d| (?:de )?\p{L}{3,} (?:de )?\d{4})|^implanta|^implementa|^j[áa] implanta|^futur/iu;

/** Quanto do texto da linha vai no `scope`: dá para reconhecer a mudança sem inchar o feed. */
const MAX_SCOPE = 160;

/** O começo do que a linha muda, sem o marcador de lista; `null` quando ela não diz. */
function clipScope(text: string): string | null {
  const clean = text.replace(/^[^\p{L}\d]+/u, '');
  if (!clean) return null;
  return clean.length > MAX_SCOPE ? `${clean.slice(0, MAX_SCOPE - 1).trimEnd()}…` : clean;
}

/**
 * As linhas da tabela "Histórico de atualizações" da NT, pela posição dos
 * textos: a coluna de cada data sai do cabeçalho, e cada data vai para a versão
 * mais próxima na vertical. Ler o texto corrido não serve: quando a data quebra
 * em duas linhas ("Implementação / futura"), as colunas se misturam e a data de
 * produção aparece como de homologação. Sem a tabela, lista vazia.
 */
export function parseRolloutTable(
  pages: readonly (readonly Cell[])[],
  rules: ReadonlyMap<number, readonly Rule[]> = new Map()
): RolloutRowDTO[] {
  const table = readHistoryTable(pages, rules);
  if (!table) return [];
  const ruled = readRuledRows(table);
  if (ruled)
    return ruled.map(({ version, text, homologation, production }) => ({
      version,
      scope: ruled.filter((r) => r.version === version).length > 1 ? clipScope(text) : null,
      homologation,
      production,
    }));
  const { below, versions, homologation, production, left } = table;
  const last = versions.at(-1)!;
  const split = (center(homologation) + center(production)) / 2;
  const rows = versions.map((v) => ({
    cell: v,
    homologation: [] as string[],
    production: [] as string[],
  }));
  const struck = table.rules.flat();
  const nearest = (y: number) =>
    rows.reduce((best, row) => (Math.abs(row.cell.y - y) < Math.abs(best.cell.y - y) ? row : best));
  for (const side of ['homologation', 'production'] as const) {
    let row: (typeof rows)[number] | undefined;
    const column = below
      .filter((c) => c.x >= left && c.y > last.y - 20)
      .filter((c) => (side === 'production' ? center(c) >= split : center(c) < split))
      .filter((c) => DATE_CELL.test(c.str) && !isStruck(c, struck))
      .sort((a, b) => b.y - a.y);
    for (const cell of column) {
      if (!row || !/^futur/i.test(cell.str)) row = nearest(cell.y);
      row[side].push(cell.str);
    }
  }

  const repeated = (version: string) => versions.filter((v) => v.str === version).length > 1;
  return rows
    .filter((row) => row.homologation.length > 0 || row.production.length > 0)
    .map((row) => ({
      version: row.cell.str,
      scope: repeated(row.cell.str)
        ? (below.find(
            (c) =>
              c.x > row.cell.x + row.cell.width &&
              c.x < left &&
              /\p{L}{2}/u.test(c.str) &&
              Math.abs(c.y - row.cell.y) <= SAME_ROW
          )?.str ?? null)
        : null,
      homologation: row.homologation.join(' ') || null,
      production: row.production.join(' ') || null,
    }));
}

/** O que o PDF de uma NT diz além do título. */
export interface NoteDetails {
  readonly rollout: RolloutRowDTO[];
  readonly taxReform: boolean;
  readonly note: NoteContentDTO;
  /** Só nos atos: as datas de obrigatoriedade do BP-e. */
  readonly deadlines?: DeadlineDTO[];
  readonly publishedAt?: string | null;
  readonly aboutBpe?: boolean;
}

const isAct = (item: Pick<NewsItemDTO, 'source'>): boolean => item.source === ACTS_LABEL;

/** Lê o PDF de uma Nota Técnica ou, com `act`, o de um ato conjunto. */
export async function readNotePdf(bytes: Uint8Array, act = false): Promise<NoteDetails> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const { items } = await extractTextItems(pdf);
    const text = items
      .flat()
      .map((i) => i.str)
      .join(' ');
    const taxReform = isTaxReform(text);
    if (act) {
      const { aboutBpe, excerpts, deadlines, date } = readActContent(text);
      return {
        rollout: [],
        taxReform,
        note: { impact: [], changes: excerpts, events: [], rules: [] },
        deadlines,
        publishedAt: date,
        aboutBpe,
      };
    }
    return {
      rollout: parseRolloutTable(items, await readRules(pdf, historyPages(items))),
      taxReform,
      note: readNoteContent(items, taxReform),
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/**
 * Ato já lido que ficou sem data, mas com texto: a leitura da data falhava com o
 * espaço antes da vírgula ("Nº 13 , DE 30 DE NOVEMBRO"). Volta para a fila até
 * `MAX_NOTE_ATTEMPTS`; o PDF só de imagem não tem data para ler e fica de fora.
 */
const needsActDate = (item: NewsItemDTO): boolean =>
  isAct(item) &&
  item.note !== undefined &&
  !item.publishedAt &&
  !item.note.changes.includes(IMAGE_ONLY);

/** Se do PDF sai só a tabela de datas (ver `FULL_CONTENT_DOCUMENTS`). */
const datesOnly = (item: NewsItemDTO): boolean =>
  !isAct(item) && !item.documents.some((d) => FULL_CONTENT_DOCUMENTS.includes(d));

/**
 * O que falta ler, na ordem: primeiro o que ainda não falhou (um PDF quebrado não passa
 * na frente de um que nunca foi tentado), depois os atos e o BP-e, que já eram lidos e
 * não esperam a carga dos outros documentos, e então os mais recentes.
 */
function rolloutQueue(items: readonly NewsItemDTO[], now: number): NewsItemDTO[] {
  const since = new Date(now - NOTE_DATES_MAX_AGE_MS).toISOString().slice(0, 10);
  const latest = new Set(latestNotes(items).map((item) => item.id));
  return items
    .filter((item) => {
      // Só arquivos dos portais oficiais: o link vem raspado de uma página de portal.
      if (!isPortalFileLink(item.link) || (item.noteAttempts ?? 0) >= MAX_NOTE_ATTEMPTS)
        return false;
      if (isAct(item)) return item.note === undefined || needsActDate(item);
      if (item.category !== 'technical-note' || isSchemaPackage(item)) return false;
      if (!datesOnly(item)) return item.note === undefined;
      return item.rollout === undefined && latest.has(item.id) && newsSortKey(item) >= since;
    })
    .sort(
      (a, b) =>
        (a.noteAttempts ?? 0) - (b.noteAttempts ?? 0) || Number(datesOnly(a)) - Number(datesOnly(b))
    );
}

/**
 * Lê o PDF das Notas Técnicas que ainda não têm cronograma, as mais recentes primeiro
 * (ver `rolloutQueue`). Cada NT é lida uma vez só; a que falha fica para a próxima
 * rodada, até `MAX_NOTE_ATTEMPTS` vezes (erro de rede não conta). Um portal que falha
 * três vezes seguidas sai da rodada, e os outros continuam.
 */
export async function addRollouts(
  feed: NewsFileDTO,
  download: PdfDownload,
  read: (bytes: Uint8Array, act: boolean) => Promise<NoteDetails> = readNotePdf,
  max = MAX_ROLLOUT_DOWNLOADS,
  clock: () => number = Date.now
): Promise<{ feed: NewsFileDTO; added: number; failed: string[] }> {
  const details = new Map<string, NoteDetails>();
  // Só as falhas que gastam tentativa: o erro de rede fica de fora.
  const failedIds = new Set<string>();
  const failed: string[] = [];
  const start = clock();
  const readAt = new Date(start).toISOString();
  const failuresInARow = new Map<string, number>();
  let downloads = 0;
  for (const item of rolloutQueue(feed.items, start)) {
    if (downloads >= max || clock() - start >= ROLLOUT_BUDGET_MS) break;
    const host = new URL(item.link!).host;
    const failures = failuresInARow.get(host) ?? 0;
    if (failures >= MAX_FAILURES_IN_A_ROW) continue;
    downloads += 1;
    try {
      const bytes = await download(item.link!);
      if (!bytes) throw new Error('a resposta não é um PDF');
      details.set(item.id, await read(bytes, isAct(item)));
      failuresInARow.delete(host);
    } catch (err) {
      failuresInARow.set(host, failures + 1);
      if (!isNetworkError(err)) failedIds.add(item.id);
      failed.push(`${item.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const items = feed.items.map((item) => {
    const found = details.get(item.id);
    // Releitura de ato que de novo não achou a data: gasta tentativa, para não
    // baixar o mesmo PDF em toda rodada.
    if (found && needsActDate(item) && !found.publishedAt) {
      return { ...item, noteAttempts: (item.noteAttempts ?? 0) + 1 };
    }
    if (!found) {
      return failedIds.has(item.id)
        ? { ...item, noteAttempts: (item.noteAttempts ?? 0) + 1 }
        : item;
    }
    // A leitura deu certo: o contador de falhas não vale mais.
    const rest: NewsItemDTO = { ...item };
    delete rest.noteAttempts;
    const rollout = found.rollout.length > MAX_ROLLOUT_ROWS ? [] : found.rollout;
    if (datesOnly(item)) return { ...rest, rollout, rolloutReadAt: readAt };
    return {
      ...rest,
      rollout,
      ...(isAct(item) ? {} : { rolloutReadAt: readAt }),
      taxReform: item.taxReform || found.taxReform,
      note: found.note,
      publishedAt: item.publishedAt ?? found.publishedAt ?? null,
      ...(found.deadlines?.length ? { deadlines: found.deadlines } : {}),
      // O título do ato não cita o BP-e; o texto dele, sim.
      ...(found.aboutBpe ? { documents: [...new Set([...item.documents, DocumentType.BPe])] } : {}),
    };
  });
  return { feed: { ...feed, items }, added: details.size, failed };
}
