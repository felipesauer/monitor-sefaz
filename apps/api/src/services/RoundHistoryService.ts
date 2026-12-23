import {
  COMPACT_HISTORY_STEP_MS,
  compactFromSeries,
  PERIOD_MS,
  type CompactHistoryDTO,
  type EnvironmentValue,
  type HistoryPeriod,
  type HistoryPointDTO,
  type IncidentDTO,
} from '@monitor-sefaz/contracts';
import type { StatusStore } from '../store/StatusStore.js';
import { maxReadingGap } from './readingGaps.js';
import type { UptimeCalculator } from './UptimeCalculator.js';

type Series = Readonly<Record<string, readonly HistoryPointDTO[]>>;

/** Estado de quando não houve leitura. */
const UNREAD = 'ERROR';

interface KnownIncident {
  readonly incident: IncidentDTO;
  /**
   * O fim, ou a última leitura quando ela segue aberta: a de um serviço que a fonte deixou
   * de cobrir não pode aparecer como em andamento em todos os períodos.
   */
  readonly knownUntil: string;
}

/** O que se deriva do histórico inteiro de um ambiente. */
export interface RoundHistory {
  /** As 72 h de todos os serviços, no formato do `/history` do Worker. */
  readonly history: CompactHistoryDTO;
  /**
   * Incidentes que tocam cada janela, contada para trás da rodada, os mais recentes primeiro.
   * O início é o da queda, mesmo quando é de antes da janela.
   */
  readonly incidents: Readonly<Record<HistoryPeriod, IncidentDTO[]>>;
}

/**
 * Guarda o que se deriva do histórico inteiro até a rodada seguinte. São mais de cem
 * mil pontos no Redis, que só mudam quando uma rodada é gravada: relê-los a cada pedido
 * parava a API por uns 150 ms.
 */
export class RoundHistoryService {
  private readonly rounds = new Map<
    EnvironmentValue,
    { readonly at: number; readonly value: Promise<RoundHistory> }
  >();

  constructor(
    private readonly store: StatusStore,
    private readonly uptimeCalculator: UptimeCalculator
  ) {}

  /** O histórico na rodada gravada em `at`. Pedidos simultâneos dividem a mesma leitura. */
  public forRound(env: EnvironmentValue, at: number): Promise<RoundHistory> {
    const kept = this.rounds.get(env);
    if (kept?.at === at) {
      return kept.value;
    }
    const round = { at, value: this.load(env, at) };
    this.rounds.set(env, round);
    // Uma falha do Redis não pode ficar guardada até a rodada seguinte.
    round.value.catch(() => {
      if (this.rounds.get(env) === round) this.rounds.delete(env);
    });
    return round.value;
  }

  private async load(env: EnvironmentValue, at: number): Promise<RoundHistory> {
    const [series, snapshot] = await Promise.all([
      this.store.getStoredHistory(env),
      this.store.getSnapshot(env),
    ]);
    const maxGap = maxReadingGap(series);
    const incidents = this.incidents(series, maxGap);
    const touching = (period: HistoryPeriod): IncidentDTO[] => {
      const from = new Date(at - PERIOD_MS[period]).toISOString();
      return incidents.filter((i) => i.knownUntil > from).map((i) => i.incident);
    };
    return {
      history: this.compact(series, new Set(snapshot.map((s) => s.id)), at, maxGap),
      incidents: { '6h': touching('6h'), '24h': touching('24h'), '72h': touching('72h') },
    };
  }

  /** As últimas 72 h de cada série. Quem saiu do painel termina "sem dados". */
  private compact(
    series: Series,
    onPanel: ReadonlySet<string>,
    at: number,
    maxGap: number
  ): CompactHistoryDTO {
    const from = new Date(at - PERIOD_MS['72h']).toISOString();
    const recent = Object.fromEntries(
      Object.entries(series).map(([id, points]) => [id, points.filter((p) => p.timestamp >= from)])
    );
    const history = compactFromSeries(
      recent,
      new Date(at).toISOString(),
      COMPACT_HISTORY_STEP_MS,
      maxGap
    );
    for (const [id, segments] of Object.entries(history.segments)) {
      const last = recent[id]?.at(-1);
      if (onPanel.has(id) || !last || last.state === UNREAD) continue;
      // Um segmento vale até o fim do histórico: sem este, a última leitura de um serviço que
      // a fonte deixou de cobrir seguiria valendo por até 72 h.
      segments.push([Date.parse(last.timestamp) + COMPACT_HISTORY_STEP_MS, UNREAD, null]);
    }
    return history;
  }

  /**
   * As ocorrências de todo o histórico guardado, as mais recentes primeiro. Só depois se
   * filtra o período: cortar os pontos antes faria o início de uma queda andar com o relógio.
   */
  private incidents(series: Series, maxGap: number): KnownIncident[] {
    return Object.entries(series)
      .flatMap(([id, points]) =>
        this.uptimeCalculator.deriveIncidents(id, points, maxGap).map((incident) => ({
          incident,
          knownUntil: incident.endedAt ?? points.at(-1)!.timestamp,
        }))
      )
      .sort((a, b) => b.incident.startedAt.localeCompare(a.incident.startedAt));
  }
}
