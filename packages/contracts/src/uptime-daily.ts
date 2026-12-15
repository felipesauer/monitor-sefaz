import { z } from 'zod';
import { isUp } from './availability.js';
import type { HistoryFileDTO, ServiceStateValue, ServiceStatusDTO } from './schemas.js';

/**
 * Disponibilidade por dia de cada serviço, acumulada pela coleta e publicada
 * como `uptime-daily.json`. É o que sustenta o relatório mensal: o histórico
 * detalhado só guarda 7 dias, e isto guarda um par de contadores por serviço e
 * por dia, durante uns 6 meses.
 */

/** Fuso do dia do relatório: o horário de Brasília, como no resto do site. */
export const UPTIME_DAILY_TIME_ZONE = 'America/Sao_Paulo';
/**
 * Dias guardados: os 6 meses do relatório com folga. Cada dia custa uns 4 KB
 * (216 serviços), e o painel baixa o arquivo inteiro na página da UF.
 */
export const UPTIME_DAILY_RETENTION_DAYS = 200;

/** `[leiturasNoAr, leiturasComDado]` de um serviço num dia. */
export const uptimeCounterSchema = z.tuple([z.number().int(), z.number().int()]);
export type UptimeCounter = z.infer<typeof uptimeCounterSchema>;

export const uptimeDailySchema = z.object({
  v: z.literal(1),
  /** Instante da última coleta incorporada. */
  updatedAt: z.string(),
  /** `{ "2026-12-15": { "NFe:SP": [287, 288] } }`, dias no horário de Brasília. */
  days: z.record(z.string(), z.record(z.string(), uptimeCounterSchema)),
});
export type UptimeDailyDTO = z.infer<typeof uptimeDailySchema>;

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

/**
 * "Sem dados" é falha da fonte, não da SEFAZ: não entra na conta, nem como
 * leitura no ar nem como leitura fora. Mesmo critério das ocorrências.
 */
function count(day: Record<string, UptimeCounter>, id: string, state: ServiceStateValue): void {
  if (state === 'ERROR') return;
  const [up, total] = day[id] ?? [0, 0];
  day[id] = [up + (isUp(state) ? 1 : 0), total + 1];
}

/** Soma uma rodada da coleta ao dia dela. Devolve um objeto novo. */
export function recordUptimeRound(
  daily: UptimeDailyDTO,
  services: readonly Pick<ServiceStatusDTO, 'id' | 'state'>[],
  generatedAt: string
): UptimeDailyDTO {
  const key = uptimeDay(generatedAt);
  const day = { ...(daily.days[key] ?? {}) };
  for (const s of services) count(day, s.id, s.state);
  return { v: 1, updatedAt: generatedAt, days: { ...daily.days, [key]: day } };
}

/**
 * Preenche os dias anteriores a `beforeDay` a partir do history.json, para o
 * relatório não começar vazio. Só dias que ainda não existem: um dia já
 * contado pela coleta nunca é sobrescrito. No history.json esses dias têm um
 * ponto por hora, então cada ponto vale uma leitura.
 */
export function seedUptimeFromHistory(
  daily: UptimeDailyDTO,
  history: HistoryFileDTO,
  beforeDay: string
): UptimeDailyDTO {
  const seeded: Record<string, Record<string, UptimeCounter>> = {};
  for (const [id, points] of Object.entries(history.series)) {
    for (const p of points) {
      const t = Date.parse(p.timestamp);
      if (Number.isNaN(t)) continue;
      const key = uptimeDay(t);
      if (key >= beforeDay || daily.days[key]) continue;
      count((seeded[key] ??= {}), id, p.state);
    }
  }
  return { ...daily, days: { ...seeded, ...daily.days } };
}

/** Tira os dias com mais de `keepDays` de idade em relação a `today`. */
export function pruneUptimeDaily(
  daily: UptimeDailyDTO,
  today: string,
  keepDays: number = UPTIME_DAILY_RETENTION_DAYS
): UptimeDailyDTO {
  const cutoff = uptimeDay(Date.parse(`${today}T12:00:00Z`) - keepDays * 86_400_000);
  const days = Object.fromEntries(Object.entries(daily.days).filter(([day]) => day > cutoff));
  return { ...daily, days };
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
