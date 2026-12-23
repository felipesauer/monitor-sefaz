import type { HistoryPeriod, HistoryPointDTO, ServiceStateValue } from './schemas.js';
import type { CompactHistoryDTO, HistorySegment, LatencyBucket } from './compact-history.js';

/**
 * A parte do histórico compacto que não depende do Zod: expandir as séries de
 * volta para pontos e as janelas de cada período. O site importa isto (pela
 * entrada `@monitor-sefaz/contracts/lite`) sem carregar a biblioteca de
 * validação; `compact-history.ts` reexporta tudo para quem já usa a entrada
 * principal.
 */

/** Duração de um bucket de latência (1h). */
export const LATENCY_BUCKET_MS = 60 * 60 * 1000;

/** Estado vigente em `ms` segundo os segmentos (o último que começou antes). */
function stateAt(segments: readonly HistorySegment[], ms: number): HistorySegment | undefined {
  let found: HistorySegment | undefined;
  for (const seg of segments) {
    if (seg[0] > ms) break;
    found = seg;
  }
  return found;
}

/** Um ponto da série expandida. */
export interface ExpandedHistoryPoint extends HistoryPointDTO {
  /**
   * Com `worstState`: o pior estado entre este ponto e o seguinte. É o que um gráfico
   * mostra. A disponibilidade sai do `state`, que é a leitura do instante: com o pior
   * estado, uma queda de 10 minutos contaria como uma hora inteira fora.
   */
  readonly worstState?: ServiceStateValue;
}

export interface ExpandOptions {
  fromMs?: number;
  toMs?: number;
  stepMs?: number;
  /** Põe em cada ponto o `worstState` do intervalo. */
  worstState?: boolean;
}

/**
 * "Sem dados" abaixo de todos: é falha da fonte, e uma leitura que falhou não apaga a
 * hora que foi lida. Só aparece no intervalo sem nenhuma leitura boa.
 */
const WORST_RANK: Record<ServiceStateValue, number> = {
  DOWN: 4,
  SLOWDOWN: 3,
  CONTINGENCY: 2,
  OPERATIONAL: 1,
  ERROR: 0,
};

/** O pior estado que valeu em algum momento de `[from, to)`. */
function worstBetween(
  segments: readonly HistorySegment[],
  from: number,
  to: number,
  initial: ServiceStateValue
): ServiceStateValue {
  let worst = initial;
  for (const [start, state] of segments) {
    if (start >= to) break;
    if (start > from && WORST_RANK[state] > WORST_RANK[worst]) worst = state;
  }
  return worst;
}

/** Latência do bucket que contém `ms` (0 quando não há amostra na hora). */
function latencyAt(buckets: readonly LatencyBucket[], ms: number): number {
  const start = Math.floor(ms / LATENCY_BUCKET_MS) * LATENCY_BUCKET_MS;
  return buckets.find((b) => b[0] === start)?.[1] ?? 0;
}

/**
 * Expande o formato compacto de volta para pontos, numa grade regular.
 *
 * `stepMs` controla a resolução da saída: o painel de detalhe pede a cadência
 * real da coleta, enquanto os sparklines dos cards pedem algo grosso (1h),
 * expandir 135 séries na resolução fina só para desenhar um sparkline de 60px
 * criaria centenas de milhares de objetos sem nenhum ganho visual.
 *
 * A grade regular também deixa `computeUptime` correto por construção: com
 * pontos equiespaçados, "operacionais / total" vira a fração de TEMPO no ar.
 *
 * Numa grade grossa, o que durou menos que o passo pode cair entre dois pontos e sumir.
 * Com `worstState`, cada ponto diz também o pior estado do intervalo que ele abre.
 */
export function expandCompactHistory(
  history: CompactHistoryDTO,
  id: string,
  options: ExpandOptions = {}
): ExpandedHistoryPoint[] {
  const segments = history.segments[id];
  if (!segments || segments.length === 0) return [];

  const step = options.stepMs ?? history.stepMs;
  const to = options.toMs ?? Date.parse(history.updatedAt);
  const from = Math.max(options.fromMs ?? Date.parse(history.from), segments[0]![0]);
  if (!Number.isFinite(step) || step <= 0 || to < from) return [];

  const buckets = history.latency[id] ?? [];
  const points: ExpandedHistoryPoint[] = [];
  for (let ms = from; ms <= to; ms += step) {
    const seg = stateAt(segments, ms);
    if (!seg) continue;
    points.push({
      timestamp: new Date(ms).toISOString(),
      state: seg[1],
      cStat: seg[2],
      latencyMs: latencyAt(buckets, ms),
      ...(options.worstState
        ? // O último ponto vai até o fim da janela, com a leitura de lá.
          { worstState: worstBetween(segments, ms, Math.min(ms + step, to + 1), seg[1]) }
        : {}),
    });
  }
  return points;
}

/** Expande TODAS as séries de uma vez (sparklines), na resolução pedida. */
export function expandAllSeries(
  history: CompactHistoryDTO,
  options: ExpandOptions = {}
): Record<string, ExpandedHistoryPoint[]> {
  const out: Record<string, ExpandedHistoryPoint[]> = {};
  for (const id of Object.keys(history.segments)) {
    out[id] = expandCompactHistory(history, id, options);
  }
  return out;
}

/** Janela (ms) de cada período suportado. */
export const PERIOD_MS: Record<HistoryPeriod, number> = {
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '72h': 72 * 60 * 60 * 1000,
};
