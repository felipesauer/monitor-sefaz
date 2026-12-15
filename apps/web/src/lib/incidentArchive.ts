import type { Incident } from './incidents.js';

export interface IncidentFilter {
  uf?: string;
  document?: string;
  /** Só as que ainda estavam abertas depois deste instante (ms). */
  since: number;
}

/** Ocorrências que tocam a janela e batem com os filtros. Numa UF, a ocorrência mostra só ela. */
export function filterIncidents(
  incidents: readonly Incident[],
  filter: IncidentFilter
): Incident[] {
  return incidents
    .filter(
      (i) =>
        (i.end ?? Number.POSITIVE_INFINITY) >= filter.since &&
        (!filter.document || i.document === filter.document) &&
        (!filter.uf || i.ufs.includes(filter.uf))
    )
    .map((i) => (filter.uf ? { ...i, ufs: [filter.uf] } : i));
}

export interface IncidentSummary {
  count: number;
  ongoing: number;
  /** Média das que voltaram, em ms; null se nenhuma voltou. */
  meanRecoveryMs: number | null;
  longestMs: number | null;
}

export function summarizeIncidents(incidents: readonly Incident[], now: number): IncidentSummary {
  const closed = incidents.filter((i) => i.end !== null);
  const spans = incidents.map((i) => (i.end ?? now) - i.start);
  return {
    count: incidents.length,
    ongoing: incidents.length - closed.length,
    meanRecoveryMs: closed.length
      ? closed.reduce((sum, i) => sum + (i.end! - i.start), 0) / closed.length
      : null,
    longestMs: spans.length ? Math.max(...spans) : null,
  };
}
