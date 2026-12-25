// @vitest-environment node
// Lê o styles.css do disco: o jsdom não aplica o CSS das telas.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/** O corpo de um bloco do CSS, até a chave que o fecha. */
function block(selector: string, source = css): string {
  const start = source.indexOf(`${selector} {`);
  expect(start, `bloco ${selector}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i);
  }
  throw new Error(`bloco ${selector} sem fim`);
}

describe('Impressão e alto contraste', () => {
  it('os marcadores de cor ficam com a cor deles', () => {
    const mark = block('.color-mark');
    expect(mark).toContain('  print-color-adjust: exact;');
    expect(mark).toContain('  forced-color-adjust: none;');
  });

  it('o botão escolhido sai sublinhado, porque a cor dele some', () => {
    const media = block('@media print, (forced-colors: active)');
    expect(block("[aria-pressed='true']", media)).toContain('text-decoration: underline');
  });
});
