import type { Incident } from './incidents.js';
import { TIME_ZONE } from './time.js';

/** A hora do dia (0 a 23) no horário de Brasília. */
const hourOf = (() => {
  const fmt = new Intl.DateTimeFormat('pt-BR', {
    hour: 'numeric',
    hourCycle: 'h23',
    timeZone: TIME_ZONE,
  });
  return (ms: number): number => Number(fmt.format(ms)) % 24;
})();

export interface IncidentHours {
  /** Quantas ocorrências entraram na conta. */
  readonly total: number;
  /** Ocorrências que começaram em cada hora do dia (0 a 23), no Brasil todo. */
  readonly national: readonly number[];
  /** O mesmo, por UF: uma queda do SVRS conta uma vez para cada UF que ele atende. */
  readonly byUf: ReadonlyMap<string, readonly number[]>;
}

/**
 * Em que hora do dia (horário de Brasília) começam as ocorrências. No Brasil
 * todo, uma queda do SVRS que derrubou 16 estados conta uma vez; por UF, conta
 * uma vez em cada estado. Só entram as que começaram a partir de `since`.
 */
export function incidentHours(incidents: readonly Incident[], since = 0): IncidentHours {
  const national = Array<number>(24).fill(0);
  const byUf = new Map<string, number[]>();
  let total = 0;
  for (const incident of incidents) {
    if (incident.start < since) continue;
    const hour = hourOf(incident.start);
    total++;
    national[hour]!++;
    for (const uf of new Set(incident.ufs)) {
      const row = byUf.get(uf) ?? Array<number>(24).fill(0);
      row[hour]!++;
      byUf.set(uf, row);
    }
  }
  return { total, national, byUf };
}

/** A hora com mais ocorrências; na empate, a primeira do dia. Sem nenhuma, null. */
export function peakHour(hours: readonly number[]): number | null {
  let best: number | null = null;
  hours.forEach((n, h) => {
    if (n > 0 && (best === null || n > hours[best]!)) best = h;
  });
  return best;
}

/** "14h". */
export const hourLabel = (hour: number): string => `${hour}h`;
