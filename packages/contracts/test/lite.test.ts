import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as lite from '../src/lite.js';
import * as main from '../src/index.js';

const SRC = (file: string) => fileURLToPath(new URL(`../src/${file}`, import.meta.url));

describe('entrada lite', () => {
  it('expõe as mesmas funções e constantes da entrada principal', () => {
    for (const [name, value] of Object.entries(lite)) {
      expect(main[name as keyof typeof main], name).toBe(value);
    }
  });

  it('não chega ao Zod por nenhum dos módulos que importa', () => {
    const seen = new Set<string>();
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(SRC(file), 'utf8');
      // O `import type` some na compilação, então pode apontar para módulos com schemas.
      const imports = source.matchAll(/^(?:import|export)\s(?!type\s)[^;]*?from '([^']+)'/gm);
      for (const [, target] of imports) {
        expect(target, file).not.toBe('zod');
        if (target!.startsWith('./')) visit(target!.slice(2).replace(/\.js$/, '.ts'));
      }
    };
    visit('lite.ts');
    expect([...seen]).toContain('news-item.ts');
    expect(seen.size).toBeGreaterThan(10);
  });
});
