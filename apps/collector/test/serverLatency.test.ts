import { describe, expect, it } from 'vitest';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { applyServerLatency } from '../src/serverLatency.js';

function service(id: string, latencyMs: number): ServiceStatusDTO {
  const [document, uf] = id.split(':') as [ServiceStatusDTO['document'], string];
  return {
    id,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: null,
    latencyMs,
    error: null,
    checkedAt: '2026-12-15T12:00:00.000Z',
  };
}

describe('applyServerLatency', () => {
  const hosts: Record<string, string | null> = {
    'NFe:MT': 'nfe.mt:443',
    'NFe:SP': 'nfe.sp:443',
    'NFe:AC': 'svrs:443',
    'DCe:MT': null,
  };
  const hostOf = (s: ServiceStatusDTO) => hosts[s.id] ?? null;

  it('usa a mediana do servidor de cada UF', () => {
    const out = applyServerLatency(
      [service('NFe:MT', 900), service('NFe:SP', 900)],
      hostOf,
      new Map([
        ['nfe.mt:443', 80],
        ['nfe.sp:443', 40],
      ]),
      new Map([
        ['nfe.mt:443', 75],
        ['nfe.sp:443', 42],
      ])
    );
    expect(out.map((s) => [s.id, s.latencyMs, s.latencyKind])).toEqual([
      ['NFe:MT', 75, 'server'],
      ['NFe:SP', 42, 'server'],
    ]);
  });

  it('mantém a latência da fonte quando o servidor não respondeu agora ou não tem endereço', () => {
    const out = applyServerLatency(
      [service('NFe:AC', 900), service('DCe:MT', 700)],
      hostOf,
      new Map(),
      new Map([['svrs:443', 60]])
    );
    expect(out.map((s) => [s.id, s.latencyMs, s.latencyKind])).toEqual([
      ['NFe:AC', 900, 'source'],
      ['DCe:MT', 700, 'source'],
    ]);
  });
});
