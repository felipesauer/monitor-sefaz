import { ALL_UFS, DocumentType } from '@monitor-sefaz/catalog';
import { z } from 'zod';
import { documentTypeSchema } from './schemas.js';
import type { UptimeDailyDTO } from './uptime-daily.js';

/** A disponibilidade de cada serviço num mês ou nos últimos dias: a resposta de `/uptime`. */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const serviceUptimeSchema = z.object({
  id: z.string(),
  document: documentTypeSchema,
  uf: z.string(),
  /** Leituras no ar, contando a contingência. */
  up: z.number().int(),
  /** Leituras com dado: a que falhou não entra na conta. */
  total: z.number().int(),
  /** De 0 a 100, com duas casas cortadas: com uma leitura fora do ar, nunca dá 100. */
  percent: z.number(),
  /** Dias do período em que o serviço teve leitura. */
  days: z.number().int(),
});
export type ServiceUptimeDTO = z.infer<typeof serviceUptimeSchema>;

export const uptimePeriodSchema = z.object({
  /** O primeiro e o último dia do período, em Brasília. O mês em andamento vai até hoje. */
  from: day,
  to: day,
  /** Todo dia de `from` a `to` tem medida. `false`: parte do período não foi medida. */
  complete: z.boolean(),
  /** O primeiro dia medido que o monitor ainda guarda. */
  since: day,
  /** A última leitura contada (ISO 8601). */
  updatedAt: z.string(),
  /** Só os serviços com leitura no período. */
  services: z.array(serviceUptimeSchema),
});
export type UptimePeriodDTO = z.infer<typeof uptimePeriodSchema>;

const DAY_MS = 86_400_000;
const dayNumber = (value: string): number => Date.parse(`${value}T00:00:00Z`) / DAY_MS;
const dayAt = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);

/** O período de um mês (`AAAA-MM`), até `today` se ele não acabou. */
export function monthPeriod(month: string, today: string): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number);
  const last = dayAt(Date.UTC(year!, m!, 0) / DAY_MS);
  return { from: `${month}-01`, to: last > today && today >= `${month}-01` ? today : last };
}

/** Os últimos `days` dias, contando `today`. */
export function lastDaysPeriod(days: number, today: string): { from: string; to: string } {
  return { from: dayAt(dayNumber(today) - days + 1), to: today };
}

/**
 * A disponibilidade dos serviços que `matches` aceita, de `from` a `to` (inclusive). É a conta
 * da `monthlyUptime`, do relatório do site, numa passada só pelos dias: no Worker são 10 ms de
 * CPU, e o arquivo cheio tem 200 dias com 216 serviços. `null` quando nenhum dia do período foi
 * medido.
 */
export function uptimePeriod(
  daily: UptimeDailyDTO,
  { from, to }: { readonly from: string; readonly to: string },
  matches: (id: string) => boolean = () => true
): UptimePeriodDTO | null {
  const measured = Object.keys(daily.days)
    .filter((d) => Object.keys(daily.days[d]!).length > 0)
    .sort();
  const inside = measured.filter((d) => d >= from && d <= to);
  if (inside.length === 0) return null;
  const asked = Object.values(DocumentType)
    .flatMap((document) => ALL_UFS.map((uf) => ({ id: `${document}:${uf}`, document, uf })))
    .filter(({ id }) => matches(id))
    .map((service) => ({ ...service, up: 0, total: 0, days: 0 }));
  for (const d of inside) {
    const counters = daily.days[d]!;
    for (const service of asked) {
      const counter = counters[service.id];
      if (!counter || counter[1] === 0) continue;
      service.up += counter[0];
      service.total += counter[1];
      service.days += 1;
    }
  }
  return {
    from,
    to,
    complete: inside.length === dayNumber(to) - dayNumber(from) + 1,
    since: measured[0]!,
    updatedAt: daily.updatedAt,
    services: asked
      .filter(({ total }) => total > 0)
      .map((s) => ({ ...s, percent: Math.floor((s.up * 10_000) / s.total) / 100 })),
  };
}
