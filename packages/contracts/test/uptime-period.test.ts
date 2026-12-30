import { describe, expect, it } from 'vitest';
import { lastDaysPeriod, monthPeriod, uptimePeriod } from '../src/uptime-period.js';
import { monthlyUptime } from '../src/uptime-day.js';

describe('períodos do /uptime', () => {
  it('o mês vai até o último dia dele, ou até hoje se não acabou', () => {
    expect(monthPeriod('2024-02', '2026-12-30')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthPeriod('2026-12', '2026-12-30')).toEqual({ from: '2026-12-01', to: '2026-12-30' });
    expect(monthPeriod('2027-01', '2026-12-30')).toEqual({ from: '2027-01-01', to: '2027-01-31' });
  });

  it('os últimos dias contam hoje e atravessam o ano', () => {
    expect(lastDaysPeriod(1, '2027-01-01')).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(lastDaysPeriod(3, '2027-01-01')).toEqual({ from: '2026-12-30', to: '2027-01-01' });
  });
});

describe('uptimePeriod', () => {
  const daily = {
    v: 1 as const,
    updatedAt: '2027-01-01T12:00:00.000Z',
    days: {
      '2026-12-31': { 'NFe:SP': [9_999, 10_000] as [number, number] },
      '2027-01-01': { 'NFe:SP': [20_000, 20_000] as [number, number] },
    },
  };

  it('soma os dias de meses diferentes, sem arredondar para 100%', () => {
    const period = uptimePeriod(daily, { from: '2026-12-31', to: '2027-01-01' });
    expect(period).toMatchObject({ complete: true, since: '2026-12-31' });
    expect(period!.services).toEqual([
      {
        id: 'NFe:SP',
        document: 'NFe',
        uf: 'SP',
        up: 29_999,
        total: 30_000,
        percent: 99.99,
        days: 2,
      },
    ]);
  });

  it('num mês, dá o mesmo que o relatório do site', () => {
    const days = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [
        new Date(Date.UTC(2026, 10, 22 + i)).toISOString().slice(0, 10),
        { 'NFe:SP': [280 + (i % 9), 288], 'CTe:MT': i % 3 ? [0, 0] : [i, 288] },
      ])
    ) as Record<string, Record<string, [number, number]>>;
    const file = { ...daily, days };
    const period = uptimePeriod(file, monthPeriod('2026-12', '2027-01-01'))!;
    expect(period.complete).toBe(true);
    for (const id of ['NFe:SP', 'CTe:MT']) {
      const { up, total, days: read } = period.services.find((s) => s.id === id)!;
      expect(monthlyUptime(file, id)[0]).toEqual({ month: '2026-12', up, total, days: read });
    }
  });

  it('sem nenhum dia medido no período, null', () => {
    expect(uptimePeriod(daily, { from: '2026-12-01', to: '2026-12-30' })).toBeNull();
  });
});
