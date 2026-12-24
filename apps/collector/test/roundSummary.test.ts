import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import type { SourceHealth } from '@monitor-sefaz/core';
import { describe, expect, it } from 'vitest';
import { buildSummary } from '../src/roundSummary.js';

const NOW = '2026-12-24T12:00:00.000Z';
const service = (id: string, state: string) => ({ id, state }) as ServiceStatusDTO;
const health = (source: string): SourceHealth => ({
  source,
  official: true,
  collected: 90,
  expected: 100,
  coverage: 0.9,
  degraded: false,
});

describe('buildSummary', () => {
  it('conta os serviços da rodada por situação', () => {
    const summary = buildSummary(
      [service('NFe:SP', 'OPERATIONAL'), service('CTe:MT', 'DOWN')],
      NOW
    );
    expect(summary).toMatchObject({
      environment: 'production',
      generatedAt: NOW,
      total: 2,
      operational: 1,
    });
    expect(summary).not.toHaveProperty('sources');
  });

  it('leva a saúde de cada fonte e deixa de fora a que o contrato não conhece', () => {
    const summary = buildSummary([], NOW, [health('svrs'), health('fonte-nova')]);
    expect(summary.sources).toEqual([health('svrs')]);
  });
});
