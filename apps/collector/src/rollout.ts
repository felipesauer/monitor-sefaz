import { extractText, extractTextItems, getDocumentProxy, type StructuredTextItem } from 'unpdf';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  isTaxReform,
  type NewsFileDTO,
  type NewsItemDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import type { PdfDownload } from './pdfCopies.js';

/** Documentos cujas Notas Técnicas têm o cronograma lido do PDF. */
const ROLLOUT_DOCUMENTS: readonly DocumentType[] = [DocumentType.BPe];

/** PDFs lidos por rodada; o resto fica para as próximas. */
export const MAX_ROLLOUT_DOWNLOADS = 8;

/** Falhas seguidas que encerram a leitura: o portal provavelmente caiu. */
const MAX_FAILURES_IN_A_ROW = 3;

type Cell = Pick<StructuredTextItem, 'str' | 'x' | 'y' | 'width'>;

const center = (cell: Cell): number => cell.x + cell.width / 2;

/** Distância vertical (pt) em que um texto ainda é da mesma linha da tabela. */
const SAME_ROW = 6;

/** Maior que a altura de qualquer página (pt), para empilhar as da tabela. */
const PAGE_GAP = 2000;

/** Uma célula de data, como as NTs escrevem. */
const DATE_CELL =
  /^(?:at[ée] )?\d{1,2}(?:\/\d| (?:de )?\p{L}{3,} (?:de )?\d{4})|^implanta|^implementa|^j[áa] implanta|^futur/iu;

const VERSION_CELL = /^\d\.\d{2}(?!\d)/;

/**
 * As linhas da tabela "Histórico de atualizações" da NT, pela posição dos
 * textos: a coluna de cada data sai do cabeçalho, e cada data vai para a versão
 * mais próxima na vertical. Ler o texto corrido não serve: quando a data quebra
 * em duas linhas ("Implementação / futura"), as colunas se misturam e a data de
 * produção aparece como de homologação. Sem a tabela, lista vazia.
 */
export function parseRolloutTable(pages: readonly (readonly Cell[])[]): RolloutRowDTO[] {
  const isHistory = (c: Cell) => /^Hist[óo]rico de atualiza/i.test(c.str.trim());
  const first = pages.findIndex((page) => page.some(isHistory));
  if (first === -1) return [];
  const historyX = pages[first]!.find(isHistory)!.x;
  const isVersion = (c: Cell) => c.x < historyX && VERSION_CELL.test(c.str.trim());
  // A tabela longa continua nas páginas seguintes, sem repetir o cabeçalho: elas
  // entram abaixo da primeira, na mesma régua vertical.
  const table = [pages[first]!];
  for (const page of pages.slice(first + 1)) {
    if (!page.some(isVersion)) break;
    table.push(page);
  }
  const cells = table.flatMap((page, n) =>
    page
      .filter((c) => c.str.trim() !== '')
      .map((c) => ({ ...c, str: c.str.trim(), y: c.y - n * PAGE_GAP }))
  );
  const history = cells.find(isHistory)!;
  const inHeader = (c: Cell) => Math.abs(c.y - history.y) <= 25 && c.x > history.x;
  const homologation = cells.find((c) => inHeader(c) && /^Homologa[çc][ãa]o$/i.test(c.str));
  const production = cells.find((c) => inHeader(c) && /Produ[çc][ãa]o$/i.test(c.str));
  if (!homologation || !production) return [];

  const below = cells.filter((c) => c.y < Math.min(history.y, homologation.y) - 2);
  const versions = below.filter(isVersion).sort((a, b) => b.y - a.y);
  const last = versions.at(-1);
  if (!last) return [];

  const split = (center(homologation) + center(production)) / 2;
  const left = homologation.x - (split - center(homologation)) / 2;
  const rows = versions.map((v) => ({
    cell: v,
    homologation: [] as string[],
    production: [] as string[],
  }));
  const nearest = (y: number) =>
    rows.reduce((best, row) => (Math.abs(row.cell.y - y) < Math.abs(best.cell.y - y) ? row : best));
  for (const side of ['homologation', 'production'] as const) {
    let row: (typeof rows)[number] | undefined;
    const column = below
      .filter((c) => c.x >= left && c.y > last.y - 20)
      .filter((c) => (side === 'production' ? center(c) >= split : center(c) < split))
      .filter((c) => DATE_CELL.test(c.str))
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
}

export async function readNotePdf(bytes: Uint8Array): Promise<NoteDetails> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const { items } = await extractTextItems(pdf);
    const { text } = await extractText(pdf, { mergePages: true });
    return { rollout: parseRolloutTable(items), taxReform: isTaxReform(text) };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

const needsRollout = (item: NewsItemDTO): boolean =>
  item.category === 'technical-note' &&
  item.rollout === undefined &&
  item.link !== null &&
  item.documents.some((d) => ROLLOUT_DOCUMENTS.includes(d));

/**
 * Lê o PDF das Notas Técnicas que ainda não têm cronograma, as mais recentes
 * primeiro. Cada NT é lida uma vez só; a que falha fica para a próxima rodada.
 */
export async function addRollouts(
  feed: NewsFileDTO,
  download: PdfDownload,
  read: (bytes: Uint8Array) => Promise<NoteDetails> = readNotePdf,
  max = MAX_ROLLOUT_DOWNLOADS
): Promise<{ feed: NewsFileDTO; added: number; failed: string[] }> {
  const details = new Map<string, NoteDetails>();
  const failed: string[] = [];
  let failuresInARow = 0;
  for (const item of feed.items.filter(needsRollout).slice(0, max)) {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) break;
    try {
      const bytes = await download(item.link!);
      if (!bytes) throw new Error('a resposta não é um PDF');
      details.set(item.id, await read(bytes));
      failuresInARow = 0;
    } catch (err) {
      failuresInARow += 1;
      failed.push(`${item.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const items = feed.items.map((item) => {
    const found = details.get(item.id);
    return found
      ? { ...item, rollout: found.rollout, taxReform: item.taxReform || found.taxReform }
      : item;
  });
  return { feed: { ...feed, items }, added: details.size, failed };
}
