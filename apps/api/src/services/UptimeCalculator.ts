import {
  averageLatency,
  countsAsIncident,
  isUp,
  type HistoryPointDTO,
  type IncidentDTO,
  type ServiceStateValue,
} from '@monitor-sefaz/contracts';

export interface UptimeStats {
  uptime: number;
  totalChecks: number;
  operationalChecks: number;
  avgLatencyMs: number | null;
}

/**
 * Deriva métricas de disponibilidade e incidentes a partir da série temporal
 * de checagens. Lógica pura (sem I/O): fácil de testar e reutilizar.
 */
export class UptimeCalculator {
  /** Disponibilidade entre as checagens com leitura: sem dados é falha da fonte, não da SEFAZ. */
  public computeUptime(points: readonly HistoryPointDTO[]): UptimeStats {
    const up = points.filter((p) => isUp(p.state));
    const operationalChecks = up.length;
    const totalChecks = operationalChecks + points.filter((p) => countsAsIncident(p.state)).length;
    const uptime =
      totalChecks === 0 ? 0 : Number(((operationalChecks / totalChecks) * 100).toFixed(2));

    const avgLatencyMs = averageLatency(up.map((p) => p.latencyMs));

    return { uptime, totalChecks, operationalChecks, avgLatencyMs };
  }

  /**
   * Deriva incidentes a partir das transições da série: um incidente começa
   * quando o serviço cai ou fica instável (`countsAsIncident`) e termina quando
   * volta. "Sem dados" não abre nem encerra nada, nem no meio de uma queda.
   *
   * Entre duas leituras com mais de `maxGapMs`, ninguém mediu: o serviço que voltou nesse
   * tempo tem a queda encerrada na última leitura de antes. O que segue fora do ar está na
   * mesma queda, porque ninguém o viu voltar.
   */
  public deriveIncidents(
    serviceId: string,
    points: readonly HistoryPointDTO[],
    maxGapMs = Number.POSITIVE_INFINITY
  ): IncidentDTO[] {
    const incidents: IncidentDTO[] = [];
    // Acumulador mutável do incidente em curso (mais claro que spreads).
    let open: {
      startedAt: string;
      worstState: ServiceStateValue;
    } | null = null;

    let previous: string | null = null;
    for (const point of points) {
      if (countsAsIncident(point.state)) {
        open ??= { startedAt: point.timestamp, worstState: point.state };
        // Só há dois estados aqui, e fora do ar é pior que instável.
        if (point.state === 'DOWN') open.worstState = 'DOWN';
      } else if (open && previous !== null && isUp(point.state)) {
        const unmeasured = Date.parse(point.timestamp) - Date.parse(previous) > maxGapMs;
        incidents.push({
          serviceId,
          startedAt: open.startedAt,
          endedAt: unmeasured ? previous : point.timestamp,
          worstState: open.worstState,
          lastMotivo: null,
        });
        open = null;
      }
      previous = point.timestamp;
    }

    if (open) {
      // incidente ainda em andamento
      incidents.push({
        serviceId,
        startedAt: open.startedAt,
        endedAt: null,
        worstState: open.worstState,
        lastMotivo: null,
      });
    }
    return incidents;
  }
}
