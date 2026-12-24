import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { emptyUptimeDaily, type UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { buildMonthlyReport, formatMonth, formatUptime } from '../src/lib/monthlyReport.js';
import { MonthlyUptimeTable } from '../src/components/MonthlyUptimeTable.js';

const daily: UptimeDailyDTO = {
  v: 1,
  updatedAt: '2026-12-15T12:00:00.000Z',
  days: {
    '2026-11-29': { 'NFe:SP': [288, 288] },
    '2026-11-30': { 'NFe:SP': [280, 288], 'NFe:MG': [1, 1] },
    '2026-12-01': { 'NFe:SP': [288, 288], 'CTe:SP': [100, 200] },
  },
};

describe('buildMonthlyReport', () => {
  it('um valor por documento e mês, só os documentos com leitura na UF', () => {
    const report = buildMonthlyReport(daily, 'SP', ['NFe', 'NFCe', 'CTe']);
    expect(report.months).toEqual(['2026-11', '2026-12']);
    expect(report.rows.map((r) => r.document)).toEqual(['NFe', 'CTe']);
    expect(report.rows[0]!.cells[0]).toEqual({ percent: (568 / 576) * 100, days: 2 });
    expect(report.rows[1]!.cells).toEqual([null, { percent: 50, days: 1 }]);
    expect(report.since).toBe('2026-11-29');
  });

  it('sem leitura na UF, sai vazio', () => {
    const report = buildMonthlyReport(daily, 'RR', ['NFe']);
    expect(report.rows).toEqual([]);
    expect(report.since).toBeNull();
  });

  it('fica com os 6 meses mais recentes', () => {
    const days: UptimeDailyDTO['days'] = {};
    for (let m = 1; m <= 9; m += 1) days[`2026-0${m}-10`] = { 'NFe:SP': [1, 1] };
    const report = buildMonthlyReport({ ...emptyUptimeDaily(), days }, 'SP', ['NFe']);
    expect(report.months).toEqual([
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
  });
});

describe('formatos', () => {
  it('mês curto em português', () => {
    expect(formatMonth('2026-12')).toBe('dez/2026');
    expect(formatMonth('2027-01')).toBe('jan/2027');
  });

  it('duas casas sem arredondar para 100%', () => {
    expect(formatUptime(99.996)).toBe('99,99%');
    expect(formatUptime(100)).toBe('100,00%');
    expect(formatUptime(98.6111)).toBe('98,61%');
  });

  it.each([
    [2_496, 2_500, '99,84%'],
    [9_999, 10_000, '99,99%'],
    [99_999, 100_000, '99,99%'],
    [7, 25, '28,00%'],
    [2, 3, '66,66%'],
  ])('%i leituras no ar de %i são %s', (up, total, expected) => {
    expect(formatUptime((up / total) * 100)).toBe(expected);
  });
});

describe('MonthlyUptimeTable', () => {
  it('mostra a tabela com os meses e os documentos', () => {
    render(<MonthlyUptimeTable uf="SP" daily={daily} documents={['NFe', 'CTe']} />);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'nov/2026' })).toBeInTheDocument();
    const cte = within(table).getByRole('row', { name: /CT-e/ });
    expect(cte).toHaveTextContent('n/d');
    expect(cte).toHaveTextContent('50,00%');
    expect(screen.getByText(/Contando desde 29\/11\/2026/)).toBeInTheDocument();
  });

  it('sem leitura, não aparece', () => {
    const { container } = render(
      <MonthlyUptimeTable uf="SP" daily={emptyUptimeDaily()} documents={['NFe']} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
