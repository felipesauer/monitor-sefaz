import type { UptimeDailyDTO } from './uptime-daily.js';

/** Partes do `uptime-daily.json` que não dependem do Zod. */

/** Fuso do dia do relatório: o horário de Brasília, como no resto do site. */
export const UPTIME_DAILY_TIME_ZONE = 'America/Sao_Paulo';

export function emptyUptimeDaily(): UptimeDailyDTO {
  return { v: 1, updatedAt: new Date(0).toISOString(), days: {} };
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: UPTIME_DAILY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Dia `AAAA-MM-DD` de um instante, no horário de Brasília. */
export function uptimeDay(at: string | number): string {
  return dayFormat.format(new Date(at));
}

/** Disponibilidade de um serviço num mês (`AAAA-MM`). */
export interface MonthlyUptime {
  readonly month: string;
  readonly up: number;
  readonly total: number;
  /** Dias com leitura no mês. */
  readonly days: number;
}

/**
 * Junta os dias em meses para um serviço. Meses sem leitura ficam de fora.
 * Ordem: o mês mais recente primeiro.
 */
export function monthlyUptime(daily: UptimeDailyDTO, id: string): MonthlyUptime[] {
  const months = new Map<string, { up: number; total: number; days: number }>();
  for (const [day, services] of Object.entries(daily.days)) {
    const counter = services[id];
    if (!counter || counter[1] === 0) continue;
    const month = day.slice(0, 7);
    const acc = months.get(month) ?? { up: 0, total: 0, days: 0 };
    acc.up += counter[0];
    acc.total += counter[1];
    acc.days += 1;
    months.set(month, acc);
  }
  return [...months.entries()]
    .map(([month, acc]) => ({ month, ...acc }))
    .sort((a, b) => b.month.localeCompare(a.month));
}
