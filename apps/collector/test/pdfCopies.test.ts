import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { NewsFileDTO, NewsItemDTO } from '@monitor-sefaz/contracts';
import {
  loadPdfFailures,
  MAX_PDF_ATTEMPTS,
  pdfCopyFileName,
  preferPdfCopy,
  syncPdfCopies,
  wantedPdfCopies,
  type PdfFailures,
} from '../src/pdfCopies.js';

const AT = '2026-12-16T02:00:00.000Z';
const NFE = (c: string) => `https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=${c}`;
const CTE = 'https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=z';
const PDF = new TextEncoder().encode('%PDF-1.7 x');

const item = (id: string, link: string | null): NewsItemDTO => ({
  id,
  title: id,
  link,
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [],
  publishedAt: null,
  firstSeenAt: AT,
});

const feed = (...items: NewsItemDTO[]): NewsFileDTO => ({ updatedAt: AT, items });
const limits = { maxFiles: 2, maxDownloads: 10, maxFailures: 3 };

describe('preferPdfCopy', () => {
  it('lê a cópia guardada em vez de baixar de novo, e baixa o que não tem cópia', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    writeFileSync(join(dir, pdfCopyFileName(NFE('a'))), PDF);
    const download = vi.fn(() => Promise.resolve(null));
    const read = preferPdfCopy(dir, download);
    expect(await read(NFE('a'))).toEqual(PDF);
    expect(download).not.toHaveBeenCalled();
    expect(await read(NFE('b'))).toBeNull();
    expect(download).toHaveBeenCalledWith(NFE('b'));
  });
});

describe('cópias dos PDFs do Portal da NF-e', () => {
  it('o nome vem só do link e cabe no que o site aceita', () => {
    expect(pdfCopyFileName(NFE('a'))).toBe(pdfCopyFileName(NFE('a')));
    expect(pdfCopyFileName(NFE('a'))).not.toBe(pdfCopyFileName(NFE('b')));
    expect(pdfCopyFileName(NFE('a'))).toMatch(/^[a-f0-9]{16}\.pdf$/);
  });

  it('guarda só os do Portal da NF-e, os mais recentes do feed primeiro', () => {
    const wanted = wantedPdfCopies(
      [
        item('1', CTE),
        item('2', NFE('a')),
        item('3', null),
        item('4', NFE('b')),
        item('5', NFE('c')),
      ],
      2
    );
    expect([...wanted.values()]).toEqual([NFE('a'), NFE('b')]);
  });

  it('baixa o que falta, apaga o que saiu e marca o feed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    writeFileSync(join(dir, pdfCopyFileName(NFE('a'))), PDF);
    writeFileSync(join(dir, 'velho.pdf'), PDF);
    const download = vi.fn(async () => PDF);

    const result = await syncPdfCopies(
      feed(item('1', NFE('a')), item('2', NFE('b')), item('3', CTE)),
      dir,
      download,
      limits
    );

    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(NFE('b'));
    expect(result).toMatchObject({ added: 1, removed: 1, failed: 0 });
    expect(readdirSync(dir).sort()).toEqual(
      [pdfCopyFileName(NFE('a')), pdfCopyFileName(NFE('b'))].sort()
    );
    expect(result.feed.items.map((i) => i.pdfCopy)).toEqual([
      pdfCopyFileName(NFE('a')),
      pdfCopyFileName(NFE('b')),
      undefined,
    ]);
  });

  it('o que não veio como PDF fica sem cópia, e o feed tira a marca antiga', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    const stale = { ...item('1', NFE('a')), pdfCopy: pdfCopyFileName(NFE('a')) };
    const result = await syncPdfCopies(feed(stale), dir, async () => null, limits);
    expect(result).toMatchObject({ added: 0, failed: 1 });
    expect(result.feed.items[0]).not.toHaveProperty('pdfCopy');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('para depois de falhas seguidas e respeita o limite por rodada', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    const many = feed(...['a', 'b', 'c', 'd', 'e'].map((c) => item(c, NFE(c))));
    const down = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    await syncPdfCopies(many, dir, down, { maxFiles: 5, maxDownloads: 10, maxFailures: 2 });
    expect(down).toHaveBeenCalledTimes(2);

    const ok = vi.fn(async () => PDF);
    const result = await syncPdfCopies(many, dir, ok, {
      maxFiles: 5,
      maxDownloads: 3,
      maxFailures: 2,
    });
    expect(ok).toHaveBeenCalledTimes(3);
    expect(result.feed.items.filter((i) => i.pdfCopy)).toHaveLength(3);
  });
});

describe('PDFs que sempre falham', () => {
  const at = (round: number) => new Date(Date.parse(AT) + round * 5 * 60_000).toISOString();
  const links = Array.from({ length: 15 }, (_, i) => NFE(`n${i}`));
  const items = feed(...links.map((link) => item(link, link)));
  const allLimits = { maxFiles: 40, maxDownloads: 10, maxFailures: 3 };
  const tooBig = new Error('maxContentLength size of 20000000 exceeded');

  /** Roda as coletas com o estado que o `collect-news.ts` guarda. */
  async function run(rounds: number, download: (link: string) => Promise<Uint8Array | null>) {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    let failures: PdfFailures = {};
    const calls: string[] = [];
    for (let round = 0; round < rounds; round += 1) {
      const result = await syncPdfCopies(
        items,
        dir,
        (link) => {
          calls.push(link);
          return download(link);
        },
        allLimits,
        failures,
        at(round)
      );
      failures = result.failures;
    }
    return { copies: readdirSync(dir).length, failures, calls };
  }

  it('três no topo da lista não travam as cópias dos outros', async () => {
    const bad = new Set(links.slice(0, 3));

    const { copies, failures } = await run(12, async (link) => {
      if (bad.has(link)) throw tooBig;
      return PDF;
    });

    expect(copies).toBe(12);
    expect(Object.keys(failures).sort()).toEqual([...bad].map(pdfCopyFileName).sort());
  });

  it('depois do limite de tentativas, o PDF ruim é baixado só uma vez por hora', async () => {
    const { calls } = await run(12 * 24, async (link) => {
      if (link === links[0]) throw tooBig;
      return PDF;
    });

    const tries = calls.filter((link) => link === links[0]).length;
    expect(tries).toBeGreaterThan(MAX_PDF_ATTEMPTS);
    expect(tries).toBeLessThan(MAX_PDF_ATTEMPTS + 25);
  });

  it('erro de rede não gasta tentativa, mas também não trava o topo da fila', async () => {
    const slow = new Set(links.slice(0, 3));

    const { copies, failures } = await run(4, async (link) => {
      if (slow.has(link)) throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
      return PDF;
    });

    expect(copies).toBe(12);
    expect(Object.values(failures).map((f) => f.attempts)).toEqual([0, 0, 0]);
  });

  it('lê o estado gravado e ignora o que não é uma falha', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pdf-')), 'pdf-failures.json');
    expect(loadPdfFailures(path)).toEqual({});
    const good = { attempts: 2, at: AT };
    writeFileSync(path, JSON.stringify({ 'a.pdf': good, 'b.pdf': { attempts: 'x' }, 'c.pdf': 1 }));
    expect(loadPdfFailures(path)).toEqual({ 'a.pdf': good });
  });
});
