import type { HistoryPeriod, HistoryPointDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import { isUp, PERIOD_MS, type ExpandedHistoryPoint } from '@monitor-sefaz/contracts/lite';
import { STATE_SEVERITY } from '../components/serviceState.js';

/**
 * Cadência fallback (ms) quando há poucos pontos para inferir o intervalo real:
 * a da coleta, que o Worker dispara a cada 5 minutos. Só serve de chute
 * inicial: com ≥2 pontos usamos a mediana real.
 */
const FALLBACK_INTERVAL_MS = 5 * 60 * 1000;

export interface UptimeStats {
  /** % de disponibilidade no período (0–100), ou null se não há leitura nele. */
  uptime: number | null;
  /** Pontos efetivamente coletados no período. */
  points: number;
  /** Pontos esperados na cadência REAL observada (mediana dos gaps). */
  expectedPoints: number;
  /** % de cobertura do período (points / expectedPoints, teto 100). */
  coverage: number;
  /** True quando há um buraco anormal, instabilidade pode ter passado batida. */
  lowCoverage: boolean;
}

/** Mediana dos intervalos (ms) entre pontos consecutivos; 0 se < 2 pontos. */
function medianGapMs(points: HistoryPointDTO[]): number {
  if (points.length < 2) return 0;
  const ts = points.map((p) => Date.parse(p.timestamp)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < ts.length; i += 1) gaps.push(ts[i]! - ts[i - 1]!);
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return gaps.length % 2 === 0 ? (gaps[mid - 1]! + gaps[mid]!) / 2 : gaps[mid]!;
}

/**
 * Calcula uptime e a CONFIABILIDADE dele. O uptime simples (operacionais /
 * total de leituras) engana com histórico esparso: uma falha de horas que caia
 * entre coletas não aparece. Em vez de comparar contra um intervalo fixo
 * presumido (a coleta é pedida a cada 5 minutos, mas o Actions pode atrasar ou
 * pular rodadas, e a série antiga é esparsa), medimos
 * a CADÊNCIA REAL pela mediana dos gaps observados e só alertamos quando há um
 * buraco anormalmente grande: aí sim uma instabilidade pode ter passado batida.
 */
export function computeUptime(points: HistoryPointDTO[], period: HistoryPeriod): UptimeStats {
  const total = points.length;
  if (total === 0) {
    return { uptime: null, points: 0, expectedPoints: 0, coverage: 0, lowCoverage: true };
  }
  // "Sem dados" é falha da fonte, não da SEFAZ (ADR-19): não derruba a disponibilidade.
  const read = points.filter((p) => p.state !== 'ERROR');
  const operational = read.filter((p) => isUp(p.state)).length;
  const uptime = read.length > 0 ? Number(((operational / read.length) * 100).toFixed(1)) : null;

  // Cadência típica observada (mediana). Com 1 ponto, cai no fallback.
  const typicalGap = medianGapMs(points);
  const interval = typicalGap > 0 ? typicalGap : FALLBACK_INTERVAL_MS;
  const expectedPoints = Math.max(1, Math.round(PERIOD_MS[period] / interval));
  const coverage = Math.min(100, Math.round((total / expectedPoints) * 100));

  // Pouco confiável quando há um buraco anormal (maior gap > 2,5× a cadência
  // típica) OU quando amostramos menos da metade do período. A 2ª condição
  // cobre o caso degenerado de 0/1 ponto, em que maxGapMs é 0 e não acusaria
  // a janela inteira sem leitura.
  const lowCoverage = coverage < 50 || maxGapMs(points) > interval * 2.5;

  return {
    uptime,
    points: total,
    expectedPoints,
    coverage,
    lowCoverage,
  };
}

/** Maior intervalo (ms) entre pontos consecutivos, para detectar buracos. */
export function maxGapMs(points: HistoryPointDTO[]): number {
  if (points.length < 2) return 0;
  const ts = points.map((p) => Date.parse(p.timestamp)).sort((a, b) => a - b);
  let max = 0;
  for (let i = 1; i < ts.length; i += 1) {
    max = Math.max(max, ts[i]! - ts[i - 1]!);
  }
  return max;
}

/** Uma faixa de tempo da barra de disponibilidade. */
export interface TimelineBucket {
  start: number;
  end: number;
  /** Pior estado lido na faixa, ou null quando não houve leitura. */
  state: ServiceStateValue | null;
  points: number;
}

/**
 * Divide a janela [end - periodMs, end] em `count` faixas iguais, cada uma com o
 * pior estado lido nela. Um segmento por leitura não cabe na tela (72h a 5 min
 * são 864 leituras), e a faixa vazia mostra o buraco de coleta em vez de
 * esticar a leitura vizinha.
 */
export function bucketTimeline(
  points: readonly ExpandedHistoryPoint[],
  end: number,
  periodMs: number,
  count = 48
): TimelineBucket[] {
  const start = end - periodMs;
  const size = periodMs / count;
  const buckets: TimelineBucket[] = Array.from({ length: count }, (_, i) => ({
    start: start + i * size,
    end: start + (i + 1) * size,
    state: null,
    points: 0,
  }));
  for (const p of points) {
    const t = Date.parse(p.timestamp);
    if (Number.isNaN(t) || t < start || t > end) continue;
    const bucket = buckets[Math.min(count - 1, Math.floor((t - start) / size))]!;
    bucket.points += 1;
    const state = p.worstState ?? p.state;
    if (!bucket.state || STATE_SEVERITY[state] > STATE_SEVERITY[bucket.state]) {
      bucket.state = state;
    }
  }
  return buckets;
}
