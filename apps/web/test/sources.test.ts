import { describe, expect, it } from 'vitest';
import { SOURCE_LABEL, sourceRank } from '../src/lib/sources.js';

describe('sources', () => {
  it('dá o rótulo de interface de cada fonte do contrato', () => {
    expect(SOURCE_LABEL.svrs).toBe('portal do SVRS');
    expect(SOURCE_LABEL.availability).toBe('portal da Receita');
    expect(SOURCE_LABEL.integranotas).toBe('IntegraNotas');
  });

  it('ordena o SVRS antes da Receita, como o consenso', () => {
    expect(sourceRank('svrs')).toBeLessThan(sourceRank('availability'));
  });

  it('põe a fonte que não conhece depois das oficiais', () => {
    expect(sourceRank('sefapr')).toBeGreaterThan(sourceRank('availability'));
    expect(sourceRank('sefapr')).toBe(sourceRank('integranotas'));
  });
});
