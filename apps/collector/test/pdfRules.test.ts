import { getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { readRules } from '../src/pdfRules.js';

/** Um PDF de uma página só com o desenho dado, em operadores do PDF. */
function drawing(content: string): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, '0');
  });
  const xref = offsets.map((offset) => `${offset} 00000 n \n`).join('');
  return new TextEncoder().encode(
    `${body}xref\n0 5\n0000000000 65535 f \n${xref}` +
      `trailer << /Size 5 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`
  );
}

const rulesOf = async (content: string) =>
  (await readRules(await getDocumentProxy(drawing(content)), [0])).get(0) ?? [];

describe('readRules', () => {
  it('acha o traço horizontal, já na posição da página', async () => {
    const [rule, ...others] = await rulesOf('q 1 0 0 1 10 100 cm 50 20 200 0.5 re f Q');
    expect(others).toEqual([]);
    expect(rule!.x1).toBeCloseTo(60);
    expect(rule!.x2).toBeCloseTo(260);
    expect(rule!.y).toBeGreaterThanOrEqual(120);
    expect(rule!.y).toBeLessThanOrEqual(120.5);
  });

  it('ignora a caixa, o traço vertical, o curto e o que não é pintado', async () => {
    const boxes = ['50 20 200 40 re f', '50 20 0.5 200 re f', '50 20 4 0.5 re f'];
    expect(await rulesOf([...boxes, '50 20 200 0.5 re n'].join(' '))).toEqual([]);
  });
});
