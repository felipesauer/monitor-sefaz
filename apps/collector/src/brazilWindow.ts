import type { BrazilLatencyDTO } from '@monitor-sefaz/contracts';
import type { BrazilProbeReport } from './brazilLatency.js';

/**
 * As últimas 24 h da medida de São Paulo, por host. Os cards usam a mediana da
 * última hora (como a medida da coleta, para um pico solto não virar o número do
 * autorizador) e a página da UF desenha o gráfico do dia. O arquivo segue de uma
 * coleta para a outra no cache do Actions, como o latency-window.json.
 *
 * Formato compacto: um horário por rodada em `times` e, por host, um valor na
 * mesma posição (`null` quando o host não respondeu ao Worker naquela rodada).
 */
export interface BrazilWindowFile {
  v: 1;
  /** Como as medidas foram feitas; quando o método muda, a janela recomeça. */
  method: string;
  times: string[];
  hosts: Record<string, (number | null)[]>;
}

/** O mesmo `PROBE_METHOD` do Worker (apps/worker/src/brazilProbe.ts). */
export const BRAZIL_WINDOW_METHOD = 'tls-hello-v1';
export const BRAZIL_WINDOW_MS = 24 * 60 * 60_000;
/** A mediana dos cards olha esta última parte da janela. */
export const BRAZIL_MEDIAN_MS = 60 * 60_000;

export function emptyBrazilWindow(method = BRAZIL_WINDOW_METHOD): BrazilWindowFile {
  return { v: 1, method, times: [], hosts: {} };
}

/** Lê o arquivo sem confiar nele: qualquer coisa fora do formato recomeça a janela. */
export function parseBrazilWindow(raw: unknown, method = BRAZIL_WINDOW_METHOD): BrazilWindowFile {
  if (!raw || typeof raw !== 'object') return emptyBrazilWindow(method);
  const file = raw as Partial<BrazilWindowFile>;
  if (
    file.v !== 1 ||
    file.method !== method ||
    !Array.isArray(file.times) ||
    !file.times.every((t) => typeof t === 'string' && Number.isFinite(Date.parse(t))) ||
    !file.hosts ||
    typeof file.hosts !== 'object'
  ) {
    return emptyBrazilWindow(method);
  }
  const n = file.times.length;
  const hosts: Record<string, (number | null)[]> = {};
  for (const [host, values] of Object.entries(file.hosts)) {
    if (!Array.isArray(values) || values.length !== n) continue;
    hosts[host] = values.map((v) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null
    );
  }
  return { v: 1, method, times: [...file.times], hosts };
}

/**
 * Acrescenta a rodada do Worker e descarta o que passou de `windowMs`. Uma
 * rodada que o Worker repetiu (o mesmo `measuredAt`) não entra duas vezes, e o
 * método novo do Worker recomeça a janela.
 */
export function recordBrazilProbe(
  file: BrazilWindowFile,
  report: BrazilProbeReport & { readonly method?: string },
  windowMs = BRAZIL_WINDOW_MS
): BrazilWindowFile {
  const base =
    report.method && report.method !== file.method ? emptyBrazilWindow(report.method) : file;
  if (base.times.includes(report.measuredAt)) return base;
  const cutoff = Date.parse(report.measuredAt) - windowMs;
  const keep = base.times.map((t) => Date.parse(t) >= cutoff);
  const times = [...base.times.filter((_, i) => keep[i]), report.measuredAt];
  const hosts: Record<string, (number | null)[]> = {};
  for (const host of new Set([...Object.keys(base.hosts), ...Object.keys(report.hosts)])) {
    const prev = (base.hosts[host] ?? base.times.map(() => null)).filter((_, i) => keep[i]);
    const m = report.hosts[host];
    const now =
      m && m.outcome === 'ok' && m.firstByteMs !== null
        ? Math.max(0, Math.round(m.firstByteMs))
        : null;
    const values = [...prev, now];
    if (values.some((v) => v !== null)) hosts[host] = values;
  }
  return { v: 1, method: base.method, times, hosts };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** Mediana de um host entre `from` (inclusive) e `to` (exclusive), em ms; `null` sem medida. */
function medianBetween(file: BrazilWindowFile, host: string, from: number, to: number) {
  const values = file.hosts[host];
  if (!values) return null;
  const picked: number[] = [];
  file.times.forEach((t, i) => {
    const at = Date.parse(t);
    const v = values[i];
    if (at >= from && at < to && v !== null && v !== undefined) picked.push(v);
  });
  return median(picked);
}

/** Mediana da última hora de um host, contada a partir de `now` (ISO). */
export function brazilHourMedian(
  file: BrazilWindowFile,
  host: string,
  now: string,
  spanMs = BRAZIL_MEDIAN_MS
): number | null {
  const end = Date.parse(now);
  return medianBetween(file, host, end - spanMs, end + 1);
}

export interface BrazilBuckets {
  /** Início do primeiro intervalo (ISO). */
  start: string;
  stepMinutes: number;
  /** Por host: a mediana de cada intervalo, `null` sem medida nele. */
  hosts: Record<string, (number | null)[]>;
}

/**
 * As 24 h em intervalos de `stepMinutes`, o último terminando no intervalo de
 * `now`: a forma que o gráfico da página da UF desenha.
 */
export function brazilBuckets(
  file: BrazilWindowFile,
  now: string,
  stepMinutes = 15,
  spanMs = BRAZIL_WINDOW_MS
): BrazilBuckets {
  const step = stepMinutes * 60_000;
  const count = Math.round(spanMs / step);
  const startMs = Math.floor(Date.parse(now) / step) * step - (count - 1) * step;
  const hosts: Record<string, (number | null)[]> = {};
  for (const host of Object.keys(file.hosts)) {
    const values = Array.from({ length: count }, (_, i) =>
      medianBetween(file, host, startMs + i * step, startMs + (i + 1) * step)
    );
    if (values.some((v) => v !== null)) hosts[host] = values;
  }
  return { start: new Date(startMs).toISOString(), stepMinutes, hosts };
}

/**
 * O `history` do brazil-latency.json: as 24 h por servidor, e por serviço o
 * índice da série do servidor dele. Serviços sem servidor medido ficam de fora.
 */
export function brazilHistory(
  buckets: BrazilBuckets,
  serviceIds: readonly string[],
  hostOf: (serviceId: string) => string | null
): NonNullable<BrazilLatencyDTO['history']> {
  const series: (number | null)[][] = [];
  const row = new Map<string, number>();
  const index: Record<string, number> = {};
  for (const id of serviceIds) {
    const host = hostOf(id);
    const values = host ? buckets.hosts[host] : undefined;
    if (!host || !values) continue;
    if (!row.has(host)) row.set(host, series.push(values) - 1);
    index[id] = row.get(host)!;
  }
  return { start: buckets.start, stepMinutes: buckets.stepMinutes, series, index };
}
