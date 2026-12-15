import type { HistoryPeriod, HistoryPointDTO } from './schemas.js';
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

/** Latência do bucket que contém `ms` (0 quando não há amostra na hora). */
function latencyAt(buckets: readonly LatencyBucket[], ms: number): number {
  const start = Math.floor(ms / LATENCY_BUCKET_MS) * LATENCY_BUCKET_MS;
  return buckets.find((b) => b[0] === start)?.[1] ?? 0;
}

/**
 * Expande o formato compacto de volta para pontos, numa grade regular.
 *
 * `stepMs` controla a resolução da saída: o painel de detalhe pede a cadência
 * real da coleta, enquanto os sparklines dos cards pedem algo grosso (1h) —
 * expandir 135 séries na resolução fina só para desenhar um sparkline de 60px
 * criaria centenas de milhares de objetos sem nenhum ganho visual.
 *
 * A grade regular também deixa `computeUptime` correto por construção: com
 * pontos equiespaçados, "operacionais / total" vira a fração de TEMPO no ar.
 */
export function expandCompactHistory(
  history: CompactHistoryDTO,
  id: string,
  options: { fromMs?: number; toMs?: number; stepMs?: number } = {}
): HistoryPointDTO[] {
  const segments = history.segments[id];
  if (!segments || segments.length === 0) return [];

  const step = options.stepMs ?? history.stepMs;
  const to = options.toMs ?? Date.parse(history.updatedAt);
  const from = Math.max(options.fromMs ?? Date.parse(history.from), segments[0]![0]);
  if (!Number.isFinite(step) || step <= 0 || to < from) return [];

  const buckets = history.latency[id] ?? [];
  const points: HistoryPointDTO[] = [];
  for (let ms = from; ms <= to; ms += step) {
    const seg = stateAt(segments, ms);
    if (!seg) continue;
    points.push({
      timestamp: new Date(ms).toISOString(),
      state: seg[1],
      cStat: seg[2],
      latencyMs: latencyAt(buckets, ms),
    });
  }
  return points;
}

/** Expande TODAS as séries de uma vez (sparklines), na resolução pedida. */
export function expandAllSeries(
  history: CompactHistoryDTO,
  options: { fromMs?: number; toMs?: number; stepMs?: number } = {}
): Record<string, HistoryPointDTO[]> {
  const out: Record<string, HistoryPointDTO[]> = {};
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
