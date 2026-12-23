import { describe, it, expect } from 'vitest';
import type { SourceHealth } from '@monitor-sefaz/core';
import { evaluateDrift } from '../src/driftCheck.js';

const src = (source: string, official: boolean, degraded: boolean): SourceHealth => ({
  source,
  official,
  collected: degraded ? 3 : 130,
  expected: 135,
  coverage: degraded ? 0.022 : 0.963,
  degraded,
});

describe('evaluateDrift', () => {
  it('sem drift quando todas as fontes oficiais estão acima do piso', () => {
    const r = evaluateDrift([
      src('svrs', true, false),
      src('availability', true, false),
      src('integranotas', false, false),
    ]);
    expect(r.drift).toBe(false);
    expect(r.degradedOfficial).toEqual([]);
  });

  it('drift quando uma fonte OFICIAL está degradada', () => {
    const r = evaluateDrift([src('svrs', true, true), src('integranotas', false, false)]);
    expect(r.drift).toBe(true);
    expect(r.degradedOfficial).toEqual(['svrs']);
  });

  it('a página da Receita conta como as outras', () => {
    const r = evaluateDrift([src('svrs', true, false), src('availability', true, true)]);
    expect(r.drift).toBe(true);
    expect(r.degradedOfficial).toEqual(['availability']);
    expect(r.lines[1]).toContain('[oficial] availability: 3/135 (2%) (DEGRADADA)');
  });

  it('terceiro (não-oficial) degradado NÃO conta como drift', () => {
    const r = evaluateDrift([src('svrs', true, false), src('integranotas', false, true)]);
    expect(r.drift).toBe(false);
    expect(r.degradedOfficial).toEqual([]);
  });

  it('separa a fonte que não respondeu da que respondeu pela metade', () => {
    const r = evaluateDrift([
      { ...src('svrs', true, true), collected: 0, coverage: 0, error: 'timeout' },
      { ...src('sefapr', true, true), collected: 0, coverage: 0 },
      { ...src('availability', true, true), collected: 81, coverage: 0.6 },
    ]);
    expect(r.problems).toEqual([
      'svrs: nenhum serviço lido (timeout).',
      'sefapr: nenhum serviço lido (sem conexão, ou a página mudou por inteiro).',
      'availability: só 81 de 135 serviços lidos. Uma das páginas falhou ou mudou de formato.',
    ]);
  });
});
