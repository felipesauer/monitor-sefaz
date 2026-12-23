import type { MaintenanceFileDTO, PlannedOutageDTO, SundayWindowDTO } from './maintenance.js';

/**
 * As contas da janela de manutenção do SVRS (domingos, das 7h às 9h de Brasília) e
 * das paradas anunciadas. Sem Zod: o site importa pela entrada `lite`.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Brasília não tem horário de verão desde 2019: UTC-3 fixo. */
const OFFSET_MS = 3 * HOUR_MS;

export const SVRS_WINDOW = { startHour: 7, endHour: 9 } as const;

/**
 * Por quanto tempo vale uma leitura do quadro do portal. A coleta lê de hora em
 * hora, então isto tolera duas leituras perdidas.
 */
export const WINDOW_FRESH_MS = 3 * HOUR_MS;

/** O dia de um instante em Brasília (`AAAA-MM-DD`). */
export const brasiliaDay = (ms: number): string =>
  new Date(ms - OFFSET_MS).toISOString().slice(0, 10);

/** O instante (ms) de uma hora de Brasília num dia `AAAA-MM-DD`. */
export const brasiliaTime = (day: string, hour = 0, minute = 0): number =>
  Date.parse(`${day}T00:00:00Z`) + OFFSET_MS + hour * HOUR_MS + minute * 60_000;

/** A janela da semana: a de hoje, se ainda não acabou, ou a do próximo domingo. */
export function nextSvrsWindow(now: number): { sunday: string; start: number; end: number } {
  const at = (ms: number) => {
    const sunday = brasiliaDay(ms);
    return {
      sunday,
      start: brasiliaTime(sunday, SVRS_WINDOW.startHour),
      end: brasiliaTime(sunday, SVRS_WINDOW.endHour),
    };
  };
  const weekday = new Date(now - OFFSET_MS).getUTCDay();
  const window = at(now + ((7 - weekday) % 7) * DAY_MS);
  return now < window.end ? window : at(window.start + 7 * DAY_MS);
}

/** Início e fim (ms) para comparar com o relógio; sem hora no aviso, vale o dia inteiro. */
export function outageSpan(outage: PlannedOutageDTO): { start: number; end: number } {
  const midnight = brasiliaTime(outage.date);
  const start = outage.start ? Date.parse(outage.start) : midnight;
  return { start, end: outage.end ? Date.parse(outage.end) : midnight + DAY_MS };
}

/** As paradas que ainda não acabaram, da mais próxima para a mais distante. */
export function upcomingOutages(
  outages: readonly PlannedOutageDTO[],
  now: number
): PlannedOutageDTO[] {
  return outages
    .filter((outage) => outageSpan(outage).end > now)
    .sort((a, b) => outageSpan(a).start - outageSpan(b).start || a.id.localeCompare(b.id));
}

/** O que o quadro do portal diz do domingo `sunday`, se foi lido há pouco. */
export function freshWindow(
  file: MaintenanceFileDTO | null | undefined,
  sunday: string,
  now: number
): SundayWindowDTO | null {
  const window = file?.window;
  if (!window || window.sunday !== sunday) return null;
  return Math.abs(now - Date.parse(window.readAt)) <= WINDOW_FRESH_MS ? window : null;
}

/**
 * Se o portal desmentiu a manutenção do domingo `sunday`: a frase conhecida, lida há
 * pouco, e nenhum aviso com data marcando uma parada nesse horário. Na dúvida, `false`,
 * e vale a janela de sempre.
 */
export function isWindowClear(
  file: MaintenanceFileDTO | null | undefined,
  sunday: string,
  now: number
): boolean {
  if (freshWindow(file, sunday, now)?.status !== 'clear') return false;
  const start = brasiliaTime(sunday, SVRS_WINDOW.startHour);
  const end = brasiliaTime(sunday, SVRS_WINDOW.endHour);
  return !file!.outages.some((outage) => {
    const span = outageSpan(outage);
    return span.start < end && span.end > start;
  });
}
