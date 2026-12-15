import type { BrazilLatencyDTO, NotificationEventDTO } from '@monitor-sefaz/contracts';

/**
 * A latência medida pelo Worker posicionado perto de São Paulo
 * (`monitor-sefaz-probe`, `GET /probe/latency`). A coleta publica a medida por
 * serviço em `brazil-latency.json`, que a página de cada UF mostra ao lado da
 * medida feita aqui (GitHub Actions, nos EUA), e registra a comparação no log.
 */

/**
 * URL do Worker de teste: `PROBE_URL`, ou a do Worker principal com `-probe` no
 * nome (`monitor-sefaz.x.workers.dev` → `monitor-sefaz-probe.x.workers.dev`).
 */
export function probeUrlFrom(workerUrl: string | undefined, probeUrl?: string): string | null {
  if (probeUrl?.trim()) return probeUrl.trim();
  if (!workerUrl?.trim()) return null;
  const derived = workerUrl.trim().replace(/^(https:\/\/[^./]+)\./, '$1-probe.');
  return derived === workerUrl.trim() ? null : derived;
}

interface HostMeasure {
  /** Da conexão TCP até o primeiro byte da resposta a um ClientHello de TLS. */
  readonly firstByteMs: number | null;
  readonly outcome: string;
  readonly detail?: string;
}

export interface BrazilProbeReport {
  readonly measuredAt: string;
  readonly colo: string | null;
  readonly country: string | null;
  /** Como o Worker mediu (ex.: `tls-hello-v1`); ausente nas versões antigas. */
  readonly method?: string;
  readonly hosts: Record<string, HostMeasure>;
}

export type BrazilProbeResult =
  { readonly report: BrazilProbeReport } | { readonly report: null; readonly reason: string };

export async function fetchBrazilProbe(
  probeUrl: string,
  timeoutMs = 45_000,
  fetchImpl: typeof fetch = fetch,
  attempts = 3
): Promise<BrazilProbeResult> {
  const url = `${probeUrl.replace(/\/$/, '')}/probe/latency`;
  let reason = '';
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
        return { report: null, reason: `${url} respondeu HTTP ${res.status} ${body}`.trim() };
      }
      return { report: (await res.json()) as BrazilProbeReport };
    } catch (err) {
      reason = `${url}: ${describeError(err)}`;
      // Só a conexão falhou (o runner às vezes não alcança o workers.dev): vale tentar de novo.
      if (!isConnectError(err)) break;
    }
  }
  return { report: null, reason: attempts > 1 ? `${reason} [${attempts} tentativas]` : reason };
}

function isConnectError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err.cause as { code?: string } | undefined)?.code ?? '';
  return /^(UND_ERR_CONNECT|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH)/.test(code);
}

/** A mensagem e a causa (o `fetch` do Node diz só "fetch failed" e põe o resto em `cause`). */
function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const detail = cause ? [cause.code, cause.message].filter(Boolean).join(' ') : '';
  return detail ? `${err.message} (${detail})` : err.message;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * O arquivo publicado: para cada serviço, o tempo até o 1º byte do servidor
 * dele, medido de São Paulo (`null` quando o servidor não respondeu ao Worker).
 * Serviços cujo servidor o Worker não mediu ficam de fora. `serviceIds` pode
 * trazer também os serviços sem leitura de status (o servidor existe no
 * catálogo, a fonte é que não publica), e `collector` a medida da coleta de
 * cada um, para a comparação da página da UF.
 */
export function brazilLatencyFile(
  report: BrazilProbeReport,
  serviceIds: readonly string[],
  hostOf: (serviceId: string) => string | null,
  collector?: Readonly<Record<string, number | null>>
): BrazilLatencyDTO {
  const services: Record<string, number | null> = {};
  for (const id of serviceIds) {
    const host = hostOf(id);
    const measure = host ? report.hosts[host] : undefined;
    if (!measure) continue;
    services[id] =
      measure.outcome === 'ok' && measure.firstByteMs !== null
        ? Math.max(0, Math.round(measure.firstByteMs))
        : null;
  }
  const file: BrazilLatencyDTO = {
    v: 1,
    measuredAt: report.measuredAt,
    colo: report.colo,
    services,
  };
  if (collector) {
    file.collector = Object.fromEntries(
      Object.keys(services).map((id) => [id, collector[id] ?? null])
    );
  }
  return file;
}

/** Linhas de log: o resumo e, por host, Brasil × Actions. */
export function describeComparison(
  report: BrazilProbeReport,
  actions: ReadonlyMap<string, number>
): string[] {
  const entries = Object.entries(report.hosts);
  const ok = entries.filter(([, m]) => m.outcome === 'ok' && m.firstByteMs !== null);
  const both = ok.filter(([host]) => actions.has(host));
  const lines = [
    `Latência no Brasil (datacenter ${report.colo ?? '?'}, ${report.country ?? '?'}): ` +
      `${ok.length} de ${entries.length} hosts responderam; mediana até o 1º byte ` +
      `${median(ok.map(([, m]) => m.firstByteMs!)) ?? '—'} ms. Nos ${both.length} hosts ` +
      `medidos pelos dois: Brasil ${median(both.map(([, m]) => m.firstByteMs!)) ?? '—'} ms ` +
      `até o 1º byte × Actions ${median(both.map(([h]) => actions.get(h)!)) ?? '—'} ms só de TLS`,
  ];
  for (const [host, m] of entries.sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(
      `  ${host}: BR ${m.firstByteMs ?? '—'} (${m.outcome}${m.detail ? `: ${m.detail}` : ''})` +
        ` · Actions ${actions.get(host) ?? '—'}`
    );
  }
  return lines;
}

/** Sem medida nova de São Paulo há este tempo, a sonda é dada como parada. */
export const BRAZIL_STALE_AFTER_MS = 30 * 60_000;
/** Enquanto seguir parada, o aviso se repete neste intervalo. */
export const BRAZIL_REMIND_EVERY_MS = 6 * 60 * 60_000;

/**
 * O aviso de sonda parada, quando cabe mandar: a última medida publicada passou
 * de `BRAZIL_STALE_AFTER_MS` e ainda não se avisou desta parada (ou o último
 * aviso já tem `BRAZIL_REMIND_EVERY_MS`). Sem medida anterior não avisa: a sonda
 * nunca funcionou ali, não parou.
 */
export function brazilProbeStaleEvent(
  lastMeasuredAt: string | null,
  now: string,
  lastAlertAt: string | null | undefined,
  reason: string
): NotificationEventDTO | null {
  const measured = lastMeasuredAt ? Date.parse(lastMeasuredAt) : NaN;
  const at = Date.parse(now);
  if (!Number.isFinite(measured) || at - measured < BRAZIL_STALE_AFTER_MS) return null;
  const alerted = lastAlertAt ? Date.parse(lastAlertAt) : NaN;
  if (Number.isFinite(alerted) && alerted >= measured && at - alerted < BRAZIL_REMIND_EVERY_MS) {
    return null;
  }
  return {
    type: 'BRAZIL_PROBE_STALE',
    occurredAt: now,
    payload: {
      lastMeasuredAt,
      minutesSince: Math.floor((at - measured) / 60_000),
      reason: reason.slice(0, 200),
    },
  };
}

/** `measuredAt` do `brazil-latency.json` publicado; `null` se não houver ou não der para ler. */
export function lastBrazilMeasuredAt(text: string | null): string | null {
  if (!text) return null;
  try {
    const at = (JSON.parse(text) as { measuredAt?: unknown }).measuredAt;
    return typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : null;
  } catch {
    return null;
  }
}
