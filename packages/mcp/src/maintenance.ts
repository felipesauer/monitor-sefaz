import type { Maintenance, PlannedOutage } from './data.js';

/**
 * Janela de manutenção programada do SVRS: domingos, das 7h às 9h no horário de
 * Brasília. As paradas que o SVRS anuncia são feitas sempre nesse intervalo, e
 * nem todo domingo tem parada. Brasília não tem horário de verão desde 2019:
 * UTC-3 fixo. É a mesma janela que o site avisa (`packages/contracts/src/maintenance-window.ts`),
 * repetida aqui para o pacote não ter dependências.
 */
export const SVRS_MAINTENANCE = { weekday: 0, startHour: 7, endHour: 9 } as const;

const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Início e fim (ms) da janela da semana de `now`: a atual, se já começou, ou a próxima. */
export function nextSvrsMaintenance(now: number): { start: number; end: number } {
  // Meia-noite de hoje em Brasília, em UTC.
  const local = new Date(now - OFFSET_MS);
  const midnight =
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + OFFSET_MS;
  const daysToSunday = (7 - local.getUTCDay()) % 7;
  let start = midnight + daysToSunday * DAY_MS + SVRS_MAINTENANCE.startHour * HOUR_MS;
  const length = (SVRS_MAINTENANCE.endHour - SVRS_MAINTENANCE.startHour) * HOUR_MS;
  if (now >= start + length) start += 7 * DAY_MS;
  return { start, end: start + length };
}

/** `true` dentro da janela de manutenção do SVRS. */
export function inSvrsMaintenance(now: number): boolean {
  const { start, end } = nextSvrsMaintenance(now);
  return now >= start && now < end;
}

/**
 * Por quanto tempo vale uma leitura do quadro do portal: a coleta lê de hora em hora,
 * então isto tolera duas leituras perdidas.
 */
const WINDOW_FRESH_MS = 3 * HOUR_MS;

/** Início e fim (ms) de uma parada; sem hora no aviso, vale o dia inteiro em Brasília. */
export function outageSpan(outage: PlannedOutage): { start: number; end: number } {
  const midnight = Date.parse(`${outage.date}T00:00:00Z`) + OFFSET_MS;
  return {
    start: outage.start ? Date.parse(outage.start) : midnight,
    end: outage.end ? Date.parse(outage.end) : midnight + DAY_MS,
  };
}

/** As paradas anunciadas que ainda não acabaram, da mais próxima para a mais distante. */
export function upcomingOutages(file: Maintenance | null, now: number): PlannedOutage[] {
  return (file?.outages ?? [])
    .filter((outage) => outageSpan(outage).end > now)
    .sort((a, b) => outageSpan(a).start - outageSpan(b).start);
}

/**
 * O que o portal diz da próxima janela. `clear`: não há manutenção nela, numa leitura
 * recente e sem parada anunciada nesse horário. `notice`: ele diz outra coisa, em `text`.
 * `usual`: sem leitura recente, vale a janela de sempre.
 */
export function windowStatus(
  file: Maintenance | null,
  now: number
): { status: 'clear' | 'notice' | 'usual'; text: string | null; readAt: string | null } {
  const { start, end } = nextSvrsMaintenance(now);
  const sunday = new Date(start - OFFSET_MS).toISOString().slice(0, 10);
  const window = file?.window;
  const usual = { status: 'usual', text: null, readAt: null } as const;
  if (!window || window.sunday !== sunday) return usual;
  if (Math.abs(now - Date.parse(window.readAt)) > WINDOW_FRESH_MS) return usual;
  if (window.status === 'notice') {
    return { status: 'notice', text: window.text, readAt: window.readAt };
  }
  const announced = file.outages.some((outage) => {
    const span = outageSpan(outage);
    return span.start < end && span.end > start;
  });
  return announced ? usual : { status: 'clear', text: window.text, readAt: window.readAt };
}
