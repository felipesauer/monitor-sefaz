import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import { summarizeServices, type ServiceStateValue, type ServiceStatusDTO } from '../src/index.js';

const service = (
  state: ServiceStateValue,
  over: Partial<ServiceStatusDTO> = {}
): ServiceStatusDTO => ({
  id: 'NFe:SP',
  document: DocumentType.NFe,
  uf: 'SP',
  authorizer: 'SP',
  environment: 'production',
  state,
  cStat: null,
  xMotivo: null,
  latencyMs: 200,
  error: null,
  checkedAt: '2026-12-23T00:00:00.000Z',
  ...over,
});

describe('summarizeServices', () => {
  it('uma fonte fora do ar, sem nenhuma queda, não conta falha nem baixa a disponibilidade', () => {
    const summary = summarizeServices([
      service('OPERATIONAL'),
      service('ERROR', { document: DocumentType.CTe, authorizer: 'SVRS', latencyMs: 9_000 }),
    ]);
    expect(summary).toMatchObject({
      total: 2,
      operational: 1,
      failing: 0,
      unread: 1,
      availability: 100,
      avgLatencyMs: 200,
    });
    expect(summary.byDocument).toEqual([
      { key: 'CTe', total: 1, operational: 0, unread: 1, availability: 0 },
      { key: 'NFe', total: 1, operational: 1, unread: 0, availability: 100 },
    ]);
    expect(summary.byAuthorizer.map((g) => g.key)).toEqual(['SP', 'SVRS']);
  });

  it('queda e lentidão contam como falha, e contingência como no ar', () => {
    const summary = summarizeServices([
      service('DOWN'),
      service('SLOWDOWN'),
      service('CONTINGENCY'),
      service('ERROR'),
    ]);
    expect(summary).toMatchObject({ operational: 1, failing: 2, unread: 1, availability: 33.3 });
  });

  it('sem serviços ou sem nenhuma leitura, a disponibilidade é 0 e a latência é nula', () => {
    for (const services of [[], [service('ERROR')]]) {
      expect(summarizeServices(services)).toMatchObject({ availability: 0, avgLatencyMs: null });
    }
  });
});
