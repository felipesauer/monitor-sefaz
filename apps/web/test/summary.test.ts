import { describe, expect, it } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { countStatus } from '../src/lib/summary.js';

const services = (...states: ServiceStateValue[]): ServiceStatusDTO[] =>
  states.map((state, i) => ({
    id: `NFe:${i}`,
    document: DocumentType.NFe,
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: state === 'OPERATIONAL' ? 200 : 9_000,
    error: null,
    checkedAt: '2026-12-15T00:00:00.000Z',
  }));

describe('countStatus', () => {
  it('separa "com problema" de "sem leitura" e mede a disponibilidade só no que foi lido', () => {
    const counts = countStatus(
      services('OPERATIONAL', 'OPERATIONAL', 'OPERATIONAL', 'DOWN', 'ERROR', 'ERROR')
    );
    expect(counts).toEqual({
      total: 6,
      operational: 3,
      failing: 1,
      unread: 2,
      availability: 75,
      avgLatencyMs: 200,
    });
  });

  it('conta contingência como no ar e instável como problema', () => {
    const counts = countStatus(services('CONTINGENCY', 'SLOWDOWN'));
    expect(counts).toMatchObject({ operational: 1, failing: 1, availability: 50 });
  });

  it('sem nenhuma leitura, não há disponibilidade a dizer', () => {
    expect(countStatus(services('ERROR')).availability).toBeNull();
    expect(countStatus([]).availability).toBeNull();
  });
});
