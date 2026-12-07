import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  TECHNICAL_NOTES_SOURCES,
  TechnicalNotesProvider,
  ctePortalDocumentOf,
  type TechnicalNotesSource,
} from '../../src/technical-notes/TechnicalNotesProvider.js';
import { parseTechnicalNotes } from '../../src/technical-notes/TechnicalNotesParser.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string, encoding: BufferEncoding = 'utf8'): string =>
  readFileSync(join(here, '..', 'fixtures', 'technical-notes', name), encoding);
const lista = fixture('lista.html', 'latin1');
const noSleep = async (): Promise<void> => {};

/** Uma fonte só, de NF-e, lendo a fixture pequena. */
const nfeOnly: TechnicalNotesSource[] = [
  {
    name: 'nfe',
    url: 'https://nfe/lista',
    parse: (html) => parseTechnicalNotes(html),
    documentOf: () => DocumentType.NFe,
  },
];

describe('TechnicalNotesProvider', () => {
  it('parseia a fixture real e marca o documento da fonte', async () => {
    const provider = new TechnicalNotesProvider(async () => lista, noSleep, undefined, nfeOnly);
    const notes = await provider.fetch();
    expect(notes).toHaveLength(3);
    expect(notes.every((n) => n.document === DocumentType.NFe)).toBe(true);
  });

  it('faz retry e tem sucesso após falha transitória', async () => {
    let calls = 0;
    const provider = new TechnicalNotesProvider(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('rede caiu');
        return lista;
      },
      noSleep,
      () => 0.5,
      nfeOnly
    );
    const notes = await provider.fetch();
    expect(calls).toBe(2);
    expect(notes).toHaveLength(3);
  });

  it('lança após esgotar as tentativas de todas as fontes', async () => {
    const provider = new TechnicalNotesProvider(
      async () => {
        throw new Error('sempre falha');
      },
      noSleep,
      () => 0.5,
      nfeOnly
    );
    await expect(provider.fetch()).rejects.toThrow(/sempre falha/);
  });

  it('lê todas as fontes reais por documento, e uma que falha não derruba as outras', async () => {
    const pages: Record<string, string> = {
      cte: fixture('cte-portal.html'),
      mdfe: fixture('svrs-mdfe.html'),
      dce: fixture('svrs-dce.html'),
      nfe: lista,
    };
    const provider = new TechnicalNotesProvider(
      async (url) => {
        const source = TECHNICAL_NOTES_SOURCES.find((s) => s.url === url)!;
        const page = pages[source.name];
        if (!page) throw new Error(`fora do ar: ${source.name}`);
        return page;
      },
      noSleep,
      () => 0.5
    );
    const { notes, documents, failures } = await provider.fetchWithDiagnostics(1);
    expect(failures.map((f) => f.source).sort()).toEqual(['nf3e', 'nfcom']);
    expect(new Set(documents)).toEqual(
      new Set([
        DocumentType.NFe,
        DocumentType.CTe,
        DocumentType.BPe,
        DocumentType.MDFe,
        DocumentType.DCe,
      ])
    );
    const count = (d: DocumentType): number => notes.filter((n) => n.document === d).length;
    expect(count(DocumentType.CTe)).toBeGreaterThan(50);
    expect(count(DocumentType.BPe)).toBeGreaterThan(10);
    expect(count(DocumentType.DCe)).toBeGreaterThan(0);
  });
});

describe('ctePortalDocumentOf', () => {
  const of = (title: string): DocumentType | null =>
    ctePortalDocumentOf({ title, link: null, publishedAt: null });

  it('separa CT-e e BP-e pelo título, e descarta as do MDF-e (que vêm do SVRS)', () => {
    expect(of('Nota Técnica BP-e 2026.006 v1.00')).toBe(DocumentType.BPe);
    expect(of('Nota Técnica BPe 2020.001')).toBe(DocumentType.BPe);
    expect(of('Nota Técnica MDF-e 2024.002')).toBeNull();
    expect(of('Nota Técnica CT-e 2026.004 v1.02')).toBe(DocumentType.CTe);
  });

  it('sem sigla no título, a NT é do CT-e', () => {
    expect(of('Nota Técnica 2012.003')).toBe(DocumentType.CTe);
  });
});
