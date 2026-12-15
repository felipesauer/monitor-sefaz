import { z } from 'zod';
import { isUp } from './availability.js';
import type { HistoryFileDTO, ServiceStateValue, ServiceStatusDTO } from './schemas.js';
import { uptimeDay } from './uptime-day.js';

// As partes sem Zod (o dia no horário de Brasília, o arquivo vazio e a soma por
// mês) ficam em uptime-day.ts, que o site importa pela entrada `lite`.
export {
  UPTIME_DAILY_TIME_ZONE,
  emptyUptimeDaily,
  monthlyUptime,
  uptimeDay,
  type MonthlyUptime,
} from './uptime-day.js';

/**
 * Disponibilidade por dia de cada serviço, acumulada pela coleta e publicada
 * como `uptime-daily.json`. É o que sustenta o relatório mensal: o histórico
 * detalhado só guarda 7 dias, e isto guarda um par de contadores por serviço e
 * por dia, durante uns 6 meses.
 */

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
