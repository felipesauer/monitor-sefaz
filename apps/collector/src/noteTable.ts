import type { StructuredTextItem } from 'unpdf';

/** Um texto do PDF com a posição: `x` da esquerda, `y` de baixo para cima (pt). */
export type Cell = Pick<StructuredTextItem, 'str' | 'x' | 'y' | 'width'>;

export const center = (cell: Cell): number => cell.x + cell.width / 2;

/** Distância vertical (pt) em que um texto ainda é da mesma linha da tabela. */
export const SAME_ROW = 6;

/** Maior que a altura de qualquer página (pt), para empilhar as da tabela. */
const PAGE_GAP = 2000;

const VERSION_CELL = /^\d\.\d{2}(?!\d)/;

export interface HistoryTable {
  /** Os textos abaixo do cabeçalho, com as páginas seguintes empilhadas embaixo. */
  readonly below: Cell[];
  /** As células de versão, de cima para baixo; nunca vazia. */
  readonly versions: Cell[];
  readonly homologation: Cell;
  readonly production: Cell;
  /** Onde terminam as descrições e começam as datas. */
  readonly left: number;
}

/** A tabela "Histórico de atualizações" da NT; `null` quando ela não está no PDF. */
export function readHistoryTable(pages: readonly (readonly Cell[])[]): HistoryTable | null {
  const isHistory = (c: Cell) => /^Hist[óo]rico de atualiza/i.test(c.str.trim());
  const first = pages.findIndex((page) => page.some(isHistory));
  if (first === -1) return null;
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
  if (!homologation || !production) return null;

  const below = cells.filter((c) => c.y < Math.min(history.y, homologation.y) - 2);
  const versions = below.filter(isVersion).sort((a, b) => b.y - a.y);
  if (versions.length === 0) return null;
  const split = (center(homologation) + center(production)) / 2;
  const left = homologation.x - (split - center(homologation)) / 2;
  return { below, versions, homologation, production, left };
}
