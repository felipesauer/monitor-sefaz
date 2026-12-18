import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileBreakerStore } from '../src/sefaPrBreaker.js';

const path = () => join(mkdtempSync(join(tmpdir(), 'breaker-')), 'sefapr-breaker.json');

describe('fileBreakerStore', () => {
  it('a pausa de uma coleta vale na seguinte', () => {
    const file = path();
    fileBreakerStore(file).save({ failures: 4, openUntil: 123 });
    expect(fileBreakerStore(file).load()).toEqual({ failures: 4, openUntil: 123 });
  });

  it('arquivo ausente ou inválido é disjuntor fechado', () => {
    const file = path();
    expect(fileBreakerStore(file).load()).toEqual({ failures: 0, openUntil: 0 });
    for (const bad of ['{', 'null', '{"failures":"x"}']) {
      writeFileSync(file, bad);
      expect(fileBreakerStore(file).load()).toEqual({ failures: 0, openUntil: 0 });
    }
  });
});
