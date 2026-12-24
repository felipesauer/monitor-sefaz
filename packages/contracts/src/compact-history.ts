import { z } from 'zod';
import { serviceStateSchema, type HistoryPointDTO, type ServiceStateValue } from './schemas.js';

/**
 * Histórico COMPACTO: o formato que a coleta acumula no KV e o Worker serve à SPA.
 *
 * Por que não reusar `historyFileSchema` (um ponto por checagem)?
 * Com a coleta de 5 em 5 minutos, 72h de janela dariam 864 pontos × 135
 * serviços = ~117 mil objetos por resposta. Como o estado praticamente não
 * muda (na série real, 5803 de 5805 pontos eram OPERATIONAL), guardar um
 * objeto por checagem é quase todo redundância.
 *
 * Então guardamos duas coisas, cada uma na resolução que o dashboard usa:
 *
 * - `segments`: run-length do ESTADO. Um segmento novo só nasce quando o
 *   estado (ou o cStat) muda. Isso preserva o instante EXATO de cada queda
 *   com a precisão da coleta, que é justamente o dado que o uptime precisa.
 * - `latency`: média da latência por bucket de 1h. O gráfico não distingue
 *   resolução mais fina que isso, e agregar corta o volume em ~12×.
 *
 * O resultado é uma resposta na casa das dezenas de KB em vez de megabytes,
 * SEM perder fidelidade no que importa (quando caiu e por quanto tempo).
 */

// Expansão, PERIOD_MS e LATENCY_BUCKET_MS ficam em compact-history-expand.ts,
// sem Zod, para o site importar sem levar a biblioteca junto.
export {
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  expandAllSeries,
  expandCompactHistory,
  type ExpandedHistoryPoint,
} from './compact-history-expand.js';
import { LATENCY_BUCKET_MS } from './compact-history-expand.js';

/** `[inícioEpochMs, estado, cStat]`, vale até o próximo segmento. */
export const historySegmentSchema = z.tuple([
  z.number(),
  serviceStateSchema,
  z.number().nullable(),
]);
export type HistorySegment = z.infer<typeof historySegmentSchema>;

/** `[inícioDoBucketEpochMs, latênciaMédiaMs]`. */
export const latencyBucketSchema = z.tuple([z.number(), z.number()]);
export type LatencyBucket = z.infer<typeof latencyBucketSchema>;

export const compactHistorySchema = z.object({
  v: z.literal(1),
  /** Instante da última coleta incorporada. */
  updatedAt: z.string(),
  /** Início da janela retida (tudo anterior já foi podado). */
  from: z.string(),
  /** Cadência nominal da coleta (ms), a grade usada ao expandir. */
  stepMs: z.number(),
  /** `{ "NFe:SP": [[ms, 'OPERATIONAL', 107], ...] }`, em ordem crescente. */
  segments: z.record(z.string(), z.array(historySegmentSchema)),
  /** `{ "NFe:SP": [[ms, 1517], ...] }`, em ordem crescente. */
  latency: z.record(z.string(), z.array(latencyBucketSchema)),
  /**
   * Quantas leituras a média da última hora de cada série já juntou, para a próxima pesar o
   * que deve. À parte, e não no bucket, para quem lê o formato de antes seguir lendo.
   */
  latencySamples: z.record(z.string(), z.number()).optional(),
  /** Os serviços que não vieram na última rodada, com a hora (ms) da última leitura de cada um. */
  unread: z.record(z.string(), z.number()).optional(),
});
export type CompactHistoryDTO = z.infer<typeof compactHistorySchema>;

/** Resposta do endpoint `/history` ao vivo. */
export const compactHistoryResponseSchema = compactHistorySchema;

/** Uma checagem individual, antes de ser incorporada ao formato compacto. */
export interface HistoryObservation {
  readonly id: string;
  readonly state: ServiceStateValue;
  readonly cStat: number | null;
  readonly latencyMs: number;
}

/**
 * Quantas rodadas um serviço pode ficar sem leitura com o estado anterior ainda valendo. Uma
 * ou duas perdidas não dizem nada; mais que isso, o trecho fica "sem dados".
 */
export const UNREAD_TOLERANCE_ROUNDS = 3;

/** Histórico compacto vazio, ancorado em `at`. */
export function emptyCompactHistory(at: string, stepMs: number): CompactHistoryDTO {
  return { v: 1, updatedAt: at, from: at, stepMs, segments: {}, latency: {} };
}

/**
 * Incorpora uma rodada de coleta ao histórico compacto (função pura).
 *
 * O estado só vira segmento novo quando MUDA: é isso que mantém a estrutura
 * pequena mesmo com coleta a cada 5 minutos. A latência é acumulada como média
 * dentro do bucket da hora corrente: guarda só quantas leituras ela juntou, e não cada uma.
 *
 * O serviço que não veio na rodada mantém o estado por `UNREAD_TOLERANCE_ROUNDS`; depois,
 * fica "sem dados" desde a última leitura. Vale igual para a coleta inteira parada.
 */
export function appendObservations(
  history: CompactHistoryDTO,
  observations: readonly HistoryObservation[],
  atMs: number
): CompactHistoryDTO {
  const segments: CompactHistoryDTO['segments'] = { ...history.segments };
  const latency: CompactHistoryDTO['latency'] = { ...history.latency };
  const latencySamples = { ...history.latencySamples };
  const bucketStart = Math.floor(atMs / LATENCY_BUCKET_MS) * LATENCY_BUCKET_MS;

  const observed = new Set(observations.map((o) => o.id));
  const previousRoundMs = Date.parse(history.updatedAt);
  const unread: Record<string, number> = {};
  for (const [id, prior] of Object.entries(segments)) {
    const lastReadMs = history.unread?.[id] ?? previousRoundMs;
    const isUnread = atMs - lastReadMs > UNREAD_TOLERANCE_ROUNDS * history.stepMs;
    if (isUnread && prior.length > 0 && prior[prior.length - 1]![1] !== 'ERROR') {
      segments[id] = [...prior, [lastReadMs + history.stepMs, 'ERROR', null]];
    }
    if (!observed.has(id)) unread[id] = lastReadMs;
  }

  for (const obs of observations) {
    const prior = segments[obs.id] ?? [];
    const last = prior[prior.length - 1];
    // Segmento novo só quando o estado (ou o cStat) muda, senão o anterior
    // continua valendo e nada é gravado.
    if (!last || last[1] !== obs.state || last[2] !== obs.cStat) {
      segments[obs.id] = [...prior, [atMs, obs.state, obs.cStat]];
    }

    const buckets = latency[obs.id] ?? [];
    const lastBucket = buckets[buckets.length - 1];
    if (lastBucket && lastBucket[0] === bucketStart) {
      // O histórico gravado antes da contagem: uma leitura por rodada desde o começo da hora.
      const samples =
        latencySamples[obs.id] ?? Math.max(1, Math.floor((atMs - bucketStart) / history.stepMs));
      const mean = lastBucket[1] + (obs.latencyMs - lastBucket[1]) / (samples + 1);
      latency[obs.id] = [...buckets.slice(0, -1), [bucketStart, Math.round(mean)]];
      latencySamples[obs.id] = samples + 1;
    } else {
      latencySamples[obs.id] = 1;
      latency[obs.id] = [...buckets, [bucketStart, Math.round(obs.latencyMs)]];
    }
  }

  return withUnread(
    { ...history, updatedAt: new Date(atMs).toISOString(), segments, latency, latencySamples },
    unread
  );
}

/** O histórico com os ausentes; sem nenhum, o campo não vai no arquivo. */
function withUnread(
  { unread: _, ...history }: CompactHistoryDTO,
  unread: Record<string, number>
): CompactHistoryDTO {
  return Object.keys(unread).length > 0 ? { ...history, unread } : history;
}

/**
 * Descarta o que ficou fora da janela de retenção.
 *
 * Segmentos exigem cuidado: o último segmento ANTERIOR ao corte não pode ser
 * jogado fora, porque é ele que descreve o estado vigente no início da janela.
 * Sem isso, um serviço estável há dias apareceria como "sem dados" no começo
 * do gráfico. Nesse caso o segmento é preservado, com o início deslocado para
 * a borda da janela. O serviço que passou a janela inteira sem leitura sai de vez.
 */
export function pruneCompactHistory(
  history: CompactHistoryDTO,
  retentionMs: number
): CompactHistoryDTO {
  const cutoff = Date.parse(history.updatedAt) - retentionMs;
  const segments: CompactHistoryDTO['segments'] = {};
  const latency: CompactHistoryDTO['latency'] = {};

  const gone = (id: string): boolean => (history.unread?.[id] ?? cutoff) < cutoff;

  for (const [id, list] of Object.entries(history.segments)) {
    if (gone(id)) continue;
    const kept = list.filter((s) => s[0] >= cutoff);
    const carried = [...list].reverse().find((s) => s[0] < cutoff);
    // Um trecho que começa na própria borda já diz o estado de lá.
    segments[id] =
      carried && kept[0]?.[0] !== cutoff ? [[cutoff, carried[1], carried[2]], ...kept] : kept;
  }
  for (const [id, list] of Object.entries(history.latency)) {
    if (!gone(id)) latency[id] = list.filter((b) => b[0] >= cutoff);
  }

  const unread = Object.fromEntries(
    Object.entries(history.unread ?? {}).filter(([id]) => !gone(id))
  );
  const from = new Date(Math.max(cutoff, Date.parse(history.from))).toISOString();
  const next = withUnread({ ...history, from, segments, latency }, unread);
  if (!history.latencySamples) return next;
  const samples = Object.entries(history.latencySamples).filter(([id]) => !gone(id));
  return { ...next, latencySamples: Object.fromEntries(samples) };
}

/** Até quando vale uma leitura: além de `maxGapMs` até a seguinte, "sem dados" desde `untilMs`. */
export type ReadingValidity = (readMs: number) => { maxGapMs: number; untilMs: number };

/**
 * Converte séries de pontos (o `history.json`) para o formato compacto, para o
 * site estático baixar só o que os minigráficos e a disponibilidade usam.
 *
 * Diferente de `appendObservations`, aqui temos todas as amostras de uma vez,
 * então a latência de cada hora é a média exata dos pontos daquela hora.
 *
 * Com `gap` em ms, um intervalo maior que ele entre dois pontos vira "sem dados": sem isso,
 * o estado de antes vale até o ponto seguinte, mesmo que ninguém tenha medido por horas. Uma
 * `ReadingValidity` faz o mesmo para séries com mais de uma resolução.
 */
export function compactFromSeries(
  series: Readonly<Record<string, readonly HistoryPointDTO[]>>,
  updatedAt: string,
  stepMs: number,
  gap: number | ReadingValidity = Number.POSITIVE_INFINITY
): CompactHistoryDTO {
  const validity: ReadingValidity =
    typeof gap === 'number' ? (ms) => ({ maxGapMs: gap, untilMs: ms + stepMs }) : gap;
  const segments: CompactHistoryDTO['segments'] = {};
  const latency: CompactHistoryDTO['latency'] = {};
  let first = Date.parse(updatedAt);

  for (const [id, raw] of Object.entries(series)) {
    const points = raw
      .map((p) => ({ ms: Date.parse(p.timestamp), p }))
      .filter((x) => Number.isFinite(x.ms))
      .sort((a, b) => a.ms - b.ms);
    if (points.length === 0) continue;
    first = Math.min(first, points[0]!.ms);

    const segs: HistorySegment[] = [];
    const sums = new Map<number, { total: number; count: number }>();
    let previousMs = points[0]!.ms;
    for (const { ms, p } of points) {
      const valid = validity(previousMs);
      if (ms - previousMs > valid.maxGapMs) segs.push([valid.untilMs, 'ERROR', null]);
      previousMs = ms;
      const last = segs[segs.length - 1];
      if (!last || last[1] !== p.state || last[2] !== p.cStat) segs.push([ms, p.state, p.cStat]);
      const bucket = Math.floor(ms / LATENCY_BUCKET_MS) * LATENCY_BUCKET_MS;
      const acc = sums.get(bucket) ?? { total: 0, count: 0 };
      acc.total += p.latencyMs;
      acc.count += 1;
      sums.set(bucket, acc);
    }
    segments[id] = segs;
    latency[id] = [...sums.entries()].map(([start, acc]) => [
      start,
      Math.round(acc.total / acc.count),
    ]);
  }

  return {
    v: 1,
    updatedAt,
    from: new Date(first).toISOString(),
    stepMs,
    segments,
    latency,
  };
}
