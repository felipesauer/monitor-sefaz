import { getResolvedPDFJS, type getDocumentProxy } from 'unpdf';
import type { Rule } from './noteTable.js';

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;
/** A matriz de transformação do PDF: `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Altura (pt) até a qual um retângulo preenchido é um traço, e não um fundo. */
const MAX_THICKNESS = 2;
/** Largura (pt) abaixo da qual um traço é pedaço de desenho, não borda nem risco. */
const MIN_LENGTH = 8;

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * Os traços horizontais das páginas pedidas: as bordas das linhas da tabela e os riscos
 * sobre as datas trocadas. O Word desenha os dois como retângulos finos preenchidos.
 * Os caminhos que só recortam (`endPath`) não aparecem na página e ficam de fora.
 */
export async function readRules(
  pdf: PdfDocument,
  pages: readonly number[]
): Promise<Map<number, Rule[]>> {
  const { OPS } = await getResolvedPDFJS();
  const found = new Map<number, Rule[]>();
  for (const index of pages) {
    const page = await pdf.getPage(index + 1);
    const { fnArray, argsArray } = await page.getOperatorList();
    const rules: Rule[] = [];
    const stack: Matrix[] = [];
    let matrix = IDENTITY;
    for (const [i, fn] of fnArray.entries()) {
      const args = argsArray[i] as unknown[];
      if (fn === OPS.save) stack.push(matrix);
      else if (fn === OPS.restore) matrix = stack.pop() ?? IDENTITY;
      else if (fn === OPS.transform) matrix = multiply(matrix, args as unknown as Matrix);
      else if (fn === OPS.constructPath && args[0] !== OPS.endPath) {
        const box = args[2] as ArrayLike<number> | null | undefined;
        if (!box || box.length < 4) continue;
        const [ax, ay] = [matrix[0] * box[0]! + matrix[4], matrix[3] * box[1]! + matrix[5]];
        const [bx, by] = [matrix[0] * box[2]! + matrix[4], matrix[3] * box[3]! + matrix[5]];
        if (Math.abs(by - ay) > MAX_THICKNESS || Math.abs(bx - ax) < MIN_LENGTH) continue;
        rules.push({ x1: Math.min(ax, bx), x2: Math.max(ax, bx), y: (ay + by) / 2 });
      }
    }
    found.set(index, rules);
  }
  return found;
}
