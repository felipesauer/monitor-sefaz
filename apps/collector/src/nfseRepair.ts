import { uptimeDay } from '@monitor-sefaz/contracts';
import type { NfseDailyFile } from './nfseDaily.js';
import { NFSE_APIS, nfseIncidents, type NfseApi, type NfseWindowFile } from '@monitor-sefaz/core';

/** Daqui em diante a sonda no Brasil decide, rodada a rodada, se a falha é da SEFAZ (ADR-99). */
export const NFSE_REPAIR_BEFORE = '2026-12-23T11:30:00.000Z';
/** O motivo que a sonda gravava quando a máquina da coleta não tinha rota. */
const NO_ANSWER = 'sem resposta em 15 s';

type Round = NfseWindowFile['rounds'][number];

export interface NfseRepair {
  window: NfseWindowFile;
  daily: NfseDailyFile;
  /** Rodadas que passaram a "sem leitura" agora. */
  rounds: number;
  /** Quedas, somando as APIs de produção, que deixaram de existir. */
  incidents: number;
}

/**
 * Corrige as rodadas antigas em que a máquina do Actions não alcançava a rede federal e
 * as quatro APIs saíram "fora do ar" juntas (ADR-129): elas passam a "sem leitura" na
 * janela de 7 dias, e a conta por dia perde as mesmas rodadas e as quedas que elas
 * formavam. Rodada de novo, não acha nada e devolve os arquivos como vieram. Pode sair
 * do código em 2027, quando a janela não tiver mais nenhuma rodada de antes do corte.
 */
export function repairNfse(
  window: NfseWindowFile,
  daily: NfseDailyFile,
  apis: readonly NfseApi[] = NFSE_APIS,
  before = NFSE_REPAIR_BEFORE
): NfseRepair {
  const unreachable = (r: Round): boolean =>
    Date.parse(r.at) < Date.parse(before) &&
    apis.every(({ id }) => r.s[id] === 'x' && r.d?.[id] === NO_ANSWER);
  const bad = window.rounds.filter(unreachable);
  if (!bad.length) return { window, daily, rounds: 0, incidents: 0 };

  const repaired: NfseWindowFile = {
    ...window,
    rounds: window.rounds.map((r) => (unreachable(r) ? { at: r.at, s: {}, ms: {} } : r)),
  };
  const days = structuredClone(daily.days);
  for (const r of bad) {
    for (const count of Object.values(days[uptimeDay(r.at)] ?? {})) {
      count[1] = Math.max(count[0], count[1] - 1);
    }
  }
  const before7d = nfseIncidents(window, apis);
  const after7d = nfseIncidents(repaired, apis);
  const shift = (list: typeof before7d, by: 1 | -1): void => {
    for (const { id, start } of list) {
      const count = days[uptimeDay(start)]?.[id];
      if (count) count[2] += by;
    }
  };
  shift(after7d, 1);
  shift(before7d, -1);
  for (const day of Object.values(days)) {
    for (const count of Object.values(day)) count[2] = Math.max(0, count[2]);
  }
  return {
    window: repaired,
    daily: { ...daily, days },
    rounds: bad.length,
    incidents: before7d.length - after7d.length,
  };
}
