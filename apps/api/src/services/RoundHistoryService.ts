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
import type { UptimeCalculator } from './UptimeCalculator.js';

/** O que se deriva do histórico inteiro de um ambiente. */
export interface RoundHistory {
  /** As 72 h de todos os serviços, no formato do `/history` do Worker. */
  readonly history: CompactHistoryDTO;
  /** Incidentes de cada janela, contada para trás da rodada, os mais recentes primeiro. */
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
    const snapshot = await this.store.getSnapshot(env);
    const series = Object.fromEntries(
      await Promise.all(
        snapshot.map(async ({ id }) => [id, await this.store.getHistory(env, id, '72h')] as const)
      )
    );
    return {
      history: compactFromSeries(series, new Date(at).toISOString(), COMPACT_HISTORY_STEP_MS),
      incidents: {
        '6h': this.incidents(series, at - PERIOD_MS['6h']),
        '24h': this.incidents(series, at - PERIOD_MS['24h']),
        '72h': this.incidents(series, at - PERIOD_MS['72h']),
      },
    };
  }

  private incidents(
    series: Readonly<Record<string, readonly HistoryPointDTO[]>>,
    fromMs: number
  ): IncidentDTO[] {
    const from = new Date(fromMs).toISOString();
    return Object.entries(series)
      .flatMap(([id, points]) =>
        this.uptimeCalculator.deriveIncidents(
          id,
          points.filter((p) => p.timestamp >= from)
        )
      )
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}
