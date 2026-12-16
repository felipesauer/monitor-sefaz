import type { MonthlyReportDTO, MonthlyReportsFileDTO } from '@monitor-sefaz/contracts';

/** Um relatório de mês para os testes, com dois estados e duas ocorrências. */
export function reportFixture(
  month = '2026-11',
  over: Partial<MonthlyReportDTO> = {}
): MonthlyReportDTO {
  return {
    month,
    generatedAt: `${month}-30T03:05:00.000Z`,
    firstDay: `${month}-11`,
    lastDay: `${month}-30`,
    days: 20,
    uptime: [9_990, 10_000],
    documents: { NFe: [4_995, 5_000], CTe: [4_995, 5_000] },
    ufs: [
      { uf: 'SP', uptime: [5_000, 5_000], documents: { NFe: [2_500, 2_500] }, incidents: 0 },
      { uf: 'MT', uptime: [4_990, 5_000], documents: { NFe: [2_490, 2_500] }, incidents: 2 },
    ],
    incidentCount: 2,
    longestIncidents: [
      {
        document: 'NFe',
        authorizer: 'MT',
        ufs: ['MT'],
        state: 'DOWN',
        start: `${month}-20T13:00:00.000Z`,
        end: `${month}-20T15:30:00.000Z`,
      },
    ],
    incidentsSince: null,
    ...over,
  };
}

export function reportsFileFixture(months = ['2026-11']): MonthlyReportsFileDTO {
  return { v: 1, months: months.map((m) => reportFixture(m)) };
}
