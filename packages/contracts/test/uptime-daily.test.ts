import { describe, expect, it } from 'vitest';
import {
  emptyUptimeDaily,
  monthlyUptime,
  pruneUptimeDaily,
  recordUptimeRound,
  seedUptimeFromHistory,
  uptimeDailySchema,
  uptimeDay,
  type HistoryFileDTO,
} from '../src/index.js';

describe('uptimeDay', () => {
  it('conta o dia no horário de Brasília', () => {
    // 01:30 UTC do dia 16 ainda é 22:30 do dia 15 em Brasília.
    expect(uptimeDay('2026-12-16T01:30:00.000Z')).toBe('2026-12-15');
    expect(uptimeDay('2026-12-16T03:30:00.000Z')).toBe('2026-12-16');
  });
});

describe('recordUptimeRound', () => {
  it('soma uma leitura por serviço no dia da coleta, sem contar "sem dados"', () => {
    let daily = emptyUptimeDaily();
    daily = recordUptimeRound(
      daily,
      [
        { id: 'NFe:SP', state: 'OPERATIONAL' },
        { id: 'CTe:SP', state: 'DOWN' },
        { id: 'NFe:AL', state: 'ERROR' },
      ],
      '2026-12-15T12:00:00.000Z'
    );
    daily = recordUptimeRound(
      daily,
      [
        { id: 'NFe:SP', state: 'CONTINGENCY' },
        { id: 'CTe:SP', state: 'OPERATIONAL' },
      ],
      '2026-12-15T12:05:00.000Z'
    );
    expect(daily.days['2026-12-15']).toEqual({ 'NFe:SP': [2, 2], 'CTe:SP': [1, 2] });
    expect(daily.updatedAt).toBe('2026-12-15T12:05:00.000Z');
    expect(uptimeDailySchema.parse(daily)).toEqual(daily);
  });
});

describe('seedUptimeFromHistory', () => {
  const history: HistoryFileDTO = {
    updatedAt: '2026-12-15T12:00:00.000Z',
    series: {
      'NFe:SP': [
        { timestamp: '2026-12-13T15:00:00.000Z', state: 'OPERATIONAL', cStat: 107, latencyMs: 1 },
        { timestamp: '2026-12-13T16:00:00.000Z', state: 'DOWN', cStat: null, latencyMs: 1 },
        { timestamp: '2026-12-14T15:00:00.000Z', state: 'OPERATIONAL', cStat: 107, latencyMs: 1 },
        { timestamp: '2026-12-15T11:00:00.000Z', state: 'OPERATIONAL', cStat: 107, latencyMs: 1 },
      ],
    },
  };

  it('preenche só os dias anteriores ao de hoje', () => {
    const daily = seedUptimeFromHistory(emptyUptimeDaily(), history, '2026-12-15');
    expect(daily.days).toEqual({
      '2026-12-13': { 'NFe:SP': [1, 2] },
      '2026-12-14': { 'NFe:SP': [1, 1] },
    });
  });

  it('não sobrescreve um dia que a coleta já contou', () => {
    const counted = {
      ...emptyUptimeDaily(),
      days: { '2026-12-14': { 'NFe:SP': [288, 288] as [number, number] } },
    };
    const daily = seedUptimeFromHistory(counted, history, '2026-12-15');
    expect(daily.days['2026-12-14']).toEqual({ 'NFe:SP': [288, 288] });
    expect(daily.days['2026-12-13']).toEqual({ 'NFe:SP': [1, 2] });
  });
});

describe('pruneUptimeDaily', () => {
  it('tira os dias além da retenção', () => {
    const daily = {
      ...emptyUptimeDaily(),
      days: { '2025-01-01': {}, '2026-12-01': {}, '2026-12-15': {} },
    };
    expect(Object.keys(pruneUptimeDaily(daily, '2026-12-15', 30).days)).toEqual([
      '2026-12-01',
      '2026-12-15',
    ]);
  });
});

describe('monthlyUptime', () => {
  it('soma os dias de cada mês, o mais recente primeiro', () => {
    const daily = {
      ...emptyUptimeDaily(),
      days: {
        '2026-11-30': { 'NFe:SP': [10, 10] as [number, number] },
        '2026-12-01': {
          'NFe:SP': [9, 10] as [number, number],
          'CTe:SP': [1, 1] as [number, number],
        },
        '2026-12-02': { 'NFe:SP': [8, 10] as [number, number] },
      },
    };
    expect(monthlyUptime(daily, 'NFe:SP')).toEqual([
      { month: '2026-12', up: 17, total: 20, days: 2 },
      { month: '2026-11', up: 10, total: 10, days: 1 },
    ]);
    expect(monthlyUptime(daily, 'MDFe:SP')).toEqual([]);
  });
});
