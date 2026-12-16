import { describe, expect, it } from 'vitest';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  BRAZIL_LATENCY_MAX_AGE_MS,
  brazilHistoryPoints,
  brazilLatencyRows,
  coversAny,
  isBrazilLatencyStale,
} from '../src/lib/brazilLatency.js';

const service = (id: string, latencyMs: number) =>
  ({ id, document: id.split(':')[0], uf: 'SP', latencyMs }) as unknown as ServiceStatusDTO;

const file = {
  v: 1 as const,
  measuredAt: '2026-12-15T18:00:00Z',
  colo: 'GRU',
  services: { 'NFe:SP': 53, 'CTe:SP': null },
};
const at = Date.parse(file.measuredAt);

describe('brazilLatencyRows', () => {
  it('junta a medida de São Paulo com a da coleta, só nos serviços medidos', () => {
    const rows = brazilLatencyRows(
      file,
      [service('NFe:SP', 351), service('CTe:SP', -1), service('MDFe:SP', 200)],
      at + 60_000
    );
    expect(rows).toEqual([
      { serviceId: 'NFe:SP', document: 'NFe', fromBrazilMs: 53, fromCollectorMs: 351 },
      { serviceId: 'CTe:SP', document: 'CTe', fromBrazilMs: null, fromCollectorMs: null },
    ]);
  });

  it('usa a medida da coleta do arquivo e acrescenta os documentos sem leitura da UF', () => {
    const withCollector = {
      ...file,
      services: { ...file.services, 'BPe:SP': 26, 'BPe:MG': 45 },
      collector: { 'NFe:SP': 150, 'CTe:SP': null, 'BPe:SP': null, 'BPe:MG': null },
    };
    const sp = { ...service('NFe:SP', 53), latencyFrom: 'sao-paulo' } as ServiceStatusDTO;
    expect(brazilLatencyRows(withCollector, [sp], at, 'SP')).toEqual([
      { serviceId: 'NFe:SP', document: 'NFe', fromBrazilMs: 53, fromCollectorMs: 150 },
      {
        serviceId: 'CTe:SP',
        document: 'CTe',
        fromBrazilMs: null,
        fromCollectorMs: null,
        noStatus: true,
      },
      {
        serviceId: 'BPe:SP',
        document: 'BPe',
        fromBrazilMs: 26,
        fromCollectorMs: null,
        noStatus: true,
      },
    ]);
  });

  it('marca a linha estimada pela conexão', () => {
    const rows = brazilLatencyRows(
      { ...file, services: { 'NFe:SP': 53, 'NFe:MS': 60 }, estimated: ['NFe:MS'] },
      [service('NFe:SP', 351), { ...service('NFe:MS', 300), uf: 'MS' } as ServiceStatusDTO],
      at
    );
    expect(rows.map((r) => r.estimated)).toEqual([undefined, true]);
  });

  it('marca a linha medida pela Globalping', () => {
    const rows = brazilLatencyRows(
      { ...file, services: { 'NFe:SP': 53, 'NFe:MS': 80 }, globalping: ['NFe:MS'] },
      [service('NFe:SP', 351), { ...service('NFe:MS', 300), uf: 'MS' } as ServiceStatusDTO],
      at
    );
    expect(rows.map((r) => r.globalping)).toEqual([undefined, true]);
  });

  it('sem a medida da coleta no arquivo, não repete a de São Paulo do card', () => {
    const sp = { ...service('NFe:SP', 53), latencyFrom: 'sao-paulo' } as ServiceStatusDTO;
    expect(brazilLatencyRows(file, [sp], at)[0]?.fromCollectorMs).toBeNull();
  });

  it('não mostra nada sem arquivo ou com medida velha', () => {
    expect(brazilLatencyRows(null, [service('NFe:SP', 1)])).toEqual([]);
    expect(
      brazilLatencyRows(file, [service('NFe:SP', 1)], at + BRAZIL_LATENCY_MAX_AGE_MS + 1)
    ).toEqual([]);
  });
});

describe('isBrazilLatencyStale e coversAny', () => {
  it('marca a medida velha e diz se a UF entra na sonda', () => {
    expect(isBrazilLatencyStale(file, at + 60_000)).toBe(false);
    expect(isBrazilLatencyStale(file, at + BRAZIL_LATENCY_MAX_AGE_MS + 1)).toBe(true);
    expect(isBrazilLatencyStale(null)).toBe(false);
    expect(coversAny(file, [service('NFe:SP', 1)])).toBe(true);
    expect(coversAny(file, [service('NFe:RJ', 1)])).toBe(false);
    expect(coversAny(file, [], 'SP')).toBe(true);
    expect(coversAny(file, [], 'RJ')).toBe(false);
  });
});

describe('brazilHistoryPoints', () => {
  it('um ponto por intervalo com medida, no meio dele', () => {
    const withHistory = {
      ...file,
      history: {
        start: '2026-12-15T17:00:00.000Z',
        stepMinutes: 15,
        series: [[50, null, 55]],
        index: { 'NFe:SP': 0 },
      },
    };
    expect(brazilHistoryPoints(withHistory, 'NFe:SP')).toEqual([
      { timestamp: '2026-12-15T17:07:30.000Z', state: 'OPERATIONAL', cStat: null, latencyMs: 50 },
      { timestamp: '2026-12-15T17:37:30.000Z', state: 'OPERATIONAL', cStat: null, latencyMs: 55 },
    ]);
    expect(brazilHistoryPoints(withHistory, 'CTe:SP')).toEqual([]);
    expect(brazilHistoryPoints(file, 'NFe:SP')).toEqual([]);
  });
});
