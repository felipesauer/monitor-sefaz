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

  it('não importa o Zod em nenhum dos módulos que reúne', () => {
    for (const file of [
      'lite.ts',
      'availability.ts',
      'service-summary.ts',
      'technical-notes.ts',
      'compact-history-expand.ts',
      'uptime-day.ts',
      'incident-archive-empty.ts',
      'incident-round.ts',
    ]) {
      const source = readFileSync(SRC(file), 'utf8');
      // Só `import type` pode apontar para módulos com schemas.
      const runtime = source
        .split('\n')
        .filter(
          (line) => /^\s*(import|export)\s.*from\s/.test(line) && !/^\s*import type\s/.test(line)
        );
      expect(source, file).not.toMatch(/from 'zod'/);
      for (const line of runtime) {
        expect(line, `${file}: ${line}`).not.toMatch(
          /schemas|compact-history\.js|uptime-daily\.js|incident-archive\.js/
        );
      }
    }
  });
});
