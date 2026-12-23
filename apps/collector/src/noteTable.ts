import type { StructuredTextItem } from 'unpdf';

/** Um traço horizontal do PDF: a borda de uma linha da tabela ou o risco sobre um texto. */
export interface Rule {
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
}

/** Um texto do PDF com a posição: `x` da esquerda, `y` de baixo para cima (pt). */
export type Cell = Pick<StructuredTextItem, 'str' | 'x' | 'y' | 'width'>;

export const center = (cell: Cell): number => cell.x + cell.width / 2;

/** Distância vertical (pt) em que um texto ainda é da mesma linha da tabela. */
export const SAME_ROW = 6;

/** Maior que a altura de qualquer página (pt), para empilhar as da tabela. */
const PAGE_GAP = 2000;

const VERSION_CELL = /^\d\.\d{2}(?!\d)/;

/**
 * O cabeçalho das duas colunas de data. As NTs da NF-e chamam a homologação de
 * "Teste"; a NT conjunta do CNPJ alfanumérico quebra as palavras no hífen
 * ("Implantação Ho-" e, embaixo, "mologação").
 */
const HOMOLOGATION_HEADER = /^(?:Implanta[çc][ãa]o )?(?:Homologa[çc][ãa]o|Teste|mologa[çc][ãa]o)$/i;
const PRODUCTION_HEADER = /(?:Produ[çc][ãa]o|^du[çc][ãa]o)$/i;

const isHistory = (c: Cell): boolean => /^Hist[óo]rico de atualiza/i.test(c.str.trim());

export interface HistoryTable {
  /** Os textos abaixo do cabeçalho, com as páginas seguintes empilhadas embaixo. */
  readonly below: Cell[];
  /** As células de versão, de cima para baixo; nunca vazia. */
  readonly versions: Cell[];
  readonly history: Cell;
  readonly homologation: Cell;
  readonly production: Cell;
  /** Onde terminam as descrições e começam as datas. */
  readonly left: number;
  /** Os traços, na mesma régua vertical dos textos, um grupo por página da tabela. */
  readonly rules: readonly (readonly Rule[])[];
}

/** As páginas da tabela: a do cabeçalho e as seguintes, enquanto trouxerem versões. */
export function historyPages(pages: readonly (readonly Cell[])[]): number[] {
  const first = pages.findIndex((page) => page.some(isHistory));
  if (first === -1) return [];
  const historyX = pages[first]!.find(isHistory)!.x;
  const found = [first];
  // A tabela longa continua nas páginas seguintes, sem repetir o cabeçalho.
  for (let n = first + 1; n < pages.length; n += 1) {
    if (!pages[n]!.some((c) => c.x < historyX && VERSION_CELL.test(c.str.trim()))) break;
    found.push(n);
  }
  return found;
}

/** A tabela "Histórico de atualizações" da NT; `null` quando ela não está no PDF. */
export function readHistoryTable(
  pages: readonly (readonly Cell[])[],
  rules: ReadonlyMap<number, readonly Rule[]> = new Map()
): HistoryTable | null {
  const numbers = historyPages(pages);
  if (numbers.length === 0) return null;
  // As páginas seguintes entram abaixo da primeira, na mesma régua vertical.
  const cells = numbers.flatMap((page, n) =>
    pages[page]!.filter((c) => c.str.trim() !== '').map((c) => ({
      ...c,
      str: c.str.trim(),
      y: c.y - n * PAGE_GAP,
    }))
  );
  const history = cells.find(isHistory)!;
  const isVersion = (c: Cell) => c.x < history.x && VERSION_CELL.test(c.str);
  const inHeader = (c: Cell) => Math.abs(c.y - history.y) <= 25 && c.x > history.x;
  const homologation = cells.find((c) => inHeader(c) && HOMOLOGATION_HEADER.test(c.str));
  const production = cells.find((c) => inHeader(c) && PRODUCTION_HEADER.test(c.str));
  if (!homologation || !production) return null;

  const below = cells.filter((c) => c.y < Math.min(history.y, homologation.y) - 2);
  const versions = below.filter(isVersion).sort((a, b) => b.y - a.y);
  if (versions.length === 0) return null;
  const split = (center(homologation) + center(production)) / 2;
  const left = homologation.x - (split - center(homologation)) / 2;
  return {
    below,
    versions,
    history,
    homologation,
    production,
    left,
    rules: numbers.map((page, n) =>
      (rules.get(page) ?? []).map((r) => ({ ...r, y: r.y - n * PAGE_GAP }))
    ),
  };
}

/** Se um traço passa pelo meio do texto: a data antiga, riscada, que a NT deixou à mostra. */
export function isStruck(cell: Cell, rules: readonly Rule[]): boolean {
  const width = Math.max(cell.width, 1);
  return rules.some(
    (r) =>
      r.y > cell.y + 1 &&
      r.y < cell.y + 7 &&
      Math.min(r.x2, cell.x + width) - Math.max(r.x1, cell.x) > width * 0.6 &&
      // A borda da linha também passa perto do texto, mas atravessa a coluna inteira.
      r.x2 - r.x1 < width * 1.4
  );
}

/** Uma linha da tabela, delimitada pelas bordas. */
export interface RuledRow {
  readonly version: string;
  readonly text: string;
  readonly homologation: string | null;
  readonly production: string | null;
}

/** Junta os traços da mesma altura e devolve as alturas que cruzam todas as colunas. */
function borders(rules: readonly Rule[], columns: readonly number[]): number[] {
  const groups: Rule[][] = [];
  for (const rule of [...rules].sort((a, b) => b.y - a.y)) {
    const group = groups.at(-1);
    if (group && group[0]!.y - rule.y <= 2) group.push(rule);
    else groups.push([rule]);
  }
  return groups
    .filter((g) => columns.every((x) => g.some((r) => r.x1 <= x && x <= r.x2)))
    .map((g) => g[0]!.y);
}

/**
 * As linhas da tabela pelas bordas desenhadas no PDF. É como se lê a tabela da
 * NF-e: a versão fica no meio da altura da linha e a data, no topo, então a data
 * mais próxima de uma versão pode ser a da linha de baixo. `null` quando as bordas não
 * separam uma linha da outra (há duas versões entre duas bordas, ou uma data sem
 * versão), para quem chama ler de outro jeito ou desistir.
 */
export function readRuledRows(table: HistoryTable): RuledRow[] | null {
  const { below, versions, homologation, production, rules } = table;
  const split = (center(homologation) + center(production)) / 2;
  const at = center(homologation);
  // Quando a borda é desenhada célula a célula, o começo da coluna está nela: a
  // estimativa pelo cabeçalho pode deixar de fora um texto mais largo.
  const edges = rules
    .flat()
    .filter((r) => r.x1 < at && r.x2 > at && r.x1 > center(table.history))
    .map((r) => r.x1);
  const left = edges.length > 0 ? Math.min(...edges) - 1 : table.left;
  const columns = [center(versions[0]!), center(homologation), center(production)];
  const top = Math.min(...[homologation, production].map((c) => c.y));

  const rows: { cells: Cell[]; version: Cell | null }[] = [];
  for (const [n, pageRules] of rules.entries()) {
    const lines = borders(pageRules, columns).filter((y) => n > 0 || y < top);
    if (lines.length < 2) return null;
    for (let i = 0; i + 1 < lines.length; i += 1) {
      const cells = below.filter((c) => c.y < lines[i]! && c.y >= lines[i + 1]! - 1);
      const found = cells.filter((c) => versions.includes(c));
      if (found.length > 1) return null;
      const version = found[0] ?? null;
      const last = rows.at(-1);
      // A linha que não coube na página continua no topo da seguinte, e a versão
      // aparece só num dos dois pedaços.
      if (n > 0 && i === 0 && last && (!version || !last.version)) {
        last.cells.push(...cells);
        last.version ??= version;
      } else {
        rows.push({ cells, version });
      }
    }
  }

  const struck = rules.flat();
  const read = (cells: readonly Cell[]): string | null => {
    const text = cells
      .filter((c) => !isStruck(c, struck))
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((c) => c.str)
      .join(' ')
      .replace(/\*+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    // Célula sem data: "-" ou "-x-".
    return /\p{L}{2}|\d/u.test(text) ? text : null;
  };
  const result: RuledRow[] = [];
  for (const { cells, version } of rows) {
    const dates = cells.filter((c) => c.x >= left);
    const row = {
      homologation: read(dates.filter((c) => center(c) < split)),
      production: read(dates.filter((c) => center(c) >= split)),
    };
    if (!row.homologation && !row.production) continue;
    if (!version) return null;
    result.push({
      version: version.str.replace(/\*+$/, ''),
      text: read(cells.filter((c) => c.x > version.x + version.width && c.x < left)) ?? '',
      ...row,
    });
  }
  return result;
}
