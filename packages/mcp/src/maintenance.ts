/**
 * Janela de manutenção programada do SVRS: domingos, das 7h às 9h no horário de
 * Brasília. As paradas que o SVRS anuncia são feitas sempre nesse intervalo, e
 * nem todo domingo tem parada. Brasília não tem horário de verão desde 2019:
 * UTC-3 fixo. É a mesma janela que o site avisa (`apps/web/src/lib/maintenance.ts`),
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
