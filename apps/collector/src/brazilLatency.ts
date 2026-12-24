import type { BrazilLatencyDTO, NotificationEventDTO } from '@monitor-sefaz/contracts';
import type { GlobalpingMeasure } from './globalping.js';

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
  /** Só a conexão TCP; o Worker manda também quando o ClientHello fica sem resposta. */
  readonly connectMs?: number;
  readonly outcome: string;
  readonly detail?: string;
  /** Marcado aqui: `firstByteMs` estimado pela conexão TCP (`estimateFromConnect`). */
  readonly estimated?: boolean;
  /** Marcado aqui: medido por uma sonda Globalping no Brasil (`applyGlobalping`). */
  readonly via?: 'globalping';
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
  let tried = 0;
  while (tried < attempts) {
    tried += 1;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
        return { report: null, reason: `${url} respondeu HTTP ${res.status} ${body}`.trim() };
      }
      const body: unknown = await res.json();
      if (!isProbeReport(body)) return { report: null, reason: `${url}: resposta fora do formato` };
      return { report: body };
    } catch (err) {
      reason = `${url}: ${describeError(err)}`;
      // Só a conexão falhou (o runner às vezes não alcança o workers.dev): vale tentar de novo.
      if (!isConnectError(err)) break;
    }
  }
  return { report: null, reason: tried > 1 ? `${reason} [${tried} tentativas]` : reason };
}

/** O que a coleta usa sem conferir de novo: a hora e, por host, um objeto. */
function isProbeReport(body: unknown): body is BrazilProbeReport {
  const { measuredAt, hosts } = (body ?? {}) as Partial<BrazilProbeReport>;
  return (
    typeof measuredAt === 'string' &&
    Number.isFinite(Date.parse(measuredAt)) &&
    typeof hosts === 'object' &&
    hosts !== null &&
    Object.values(hosts).every((m) => typeof m === 'object' && m !== null)
  );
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

/** Hosts com as duas medidas que bastam para confiar na razão entre elas. */
export const MIN_RATIO_HOSTS = 5;

/**
 * Alguns servidores aceitam a conexão TCP vinda de São Paulo mas nunca
 * respondem ao ClientHello (os do MS, o www.sefaz.mt, o sefazvirtual). Para
 * não deixá-los sem medida, estima o tempo até o 1º byte pela conexão:
 * `connectMs` vezes a razão mediana entre as duas medidas nos hosts que deram
 * ambas nesta mesma rodada, do mesmo datacenter. Os estimados saem marcados.
 * Sem hosts suficientes para a razão, devolve o relatório como veio.
 */
export function estimateFromConnect(report: BrazilProbeReport): BrazilProbeReport {
  const ratios = Object.values(report.hosts)
    .filter((m) => m.outcome === 'ok' && m.firstByteMs !== null && !m.via && (m.connectMs ?? 0) > 0)
    .map((m) => m.firstByteMs! / m.connectMs!);
  if (ratios.length < MIN_RATIO_HOSTS) return report;
  const ratio = [...ratios].sort((a, b) => a - b)[Math.floor(ratios.length / 2)]!;
  const hosts: Record<string, HostMeasure> = {};
  for (const [host, m] of Object.entries(report.hosts)) {
    hosts[host] =
      m.firstByteMs === null && typeof m.connectMs === 'number' && m.connectMs > 0
        ? {
            ...m,
            firstByteMs: Math.round(m.connectMs * ratio),
            outcome: 'ok',
            estimated: true,
            detail:
              `estimada pela conexão TCP, ${m.connectMs} ms × ${ratio.toFixed(2)}` +
              (m.via === 'globalping' && m.detail ? ` (${m.detail})` : ''),
          }
        : m;
  }
  return { ...report, hosts };
}

/** Hosts que o Worker não conseguiu medir: candidatos à sonda Globalping. */
export function hostsWithoutFirstByte(report: BrazilProbeReport): string[] {
  return Object.entries(report.hosts)
    .filter(([, m]) => m.firstByteMs === null)
    .map(([host]) => host)
    .sort();
}

/**
 * Põe no relatório do Worker as medidas da Globalping, só nos hosts que ficaram
 * sem o tempo até o 1º byte. Uma sonda que também falhou não muda nada: o host
 * segue para a estimativa pela conexão (`estimateFromConnect`). Um ping TCP da
 * sonda só entra onde o Worker nem conectou: dá a conexão que a estimativa usa.
 */
export function applyGlobalping(
  report: BrazilProbeReport,
  measures: readonly GlobalpingMeasure[]
): BrazilProbeReport {
  const byHost = new Map(measures.map((m) => [m.host, m] as const));
  const hosts: Record<string, HostMeasure> = {};
  for (const [host, m] of Object.entries(report.hosts)) {
    const g = byHost.get(host);
    if (
      m.firstByteMs === null &&
      g?.kind === 'tcp' &&
      g.outcome === 'ok' &&
      g.connectMs !== null &&
      !(typeof m.connectMs === 'number' && m.connectMs > 0)
    ) {
      hosts[host] = { ...m, connectMs: g.connectMs, detail: g.detail, via: 'globalping' };
      continue;
    }
    hosts[host] =
      m.firstByteMs === null && !g?.kind && g?.outcome === 'ok' && g.firstByteMs !== null
        ? {
            firstByteMs: g.firstByteMs,
            ...(g.connectMs !== null ? { connectMs: g.connectMs } : {}),
            outcome: 'ok',
            detail: g.detail,
            via: 'globalping',
          }
        : m;
  }
  return { ...report, hosts };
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
  const estimated = Object.keys(services).filter((id) => {
    const host = hostOf(id);
    return host ? report.hosts[host]?.estimated === true : false;
  });
  if (estimated.length) file.estimated = estimated;
  const globalping = Object.keys(services).filter((id) => {
    const host = hostOf(id);
    return host ? report.hosts[host]?.via === 'globalping' : false;
  });
  if (globalping.length) file.globalping = globalping;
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
  const ok = entries.filter(
    ([, m]) => m.outcome === 'ok' && m.firstByteMs !== null && !m.estimated && !m.via
  );
  const estimated = entries.filter(([, m]) => m.estimated).length;
  const globalping = entries.filter(([, m]) => m.via === 'globalping').length;
  const both = ok.filter(([host]) => actions.has(host));
  const lines = [
    `Latência no Brasil (datacenter ${report.colo ?? '?'}, ${report.country ?? '?'}): ` +
      `${ok.length} de ${entries.length} hosts responderam` +
      (estimated
        ? ` e ${estimated} ${estimated === 1 ? 'só aceitou' : 'só aceitaram'} a conexão (estimado por ela)`
        : '') +
      (globalping
        ? `, ${globalping} ${globalping === 1 ? 'medido' : 'medidos'} por uma sonda Globalping`
        : '') +
      `; mediana até o 1º byte ` +
      `${median(ok.map(([, m]) => m.firstByteMs!)) ?? 'n/d'} ms. Nos ${both.length} hosts ` +
      `medidos pelos dois: Brasil ${median(both.map(([, m]) => m.firstByteMs!)) ?? 'n/d'} ms ` +
      `até o 1º byte × Actions ${median(both.map(([h]) => actions.get(h)!)) ?? 'n/d'} ms só de TLS`,
  ];
  for (const [host, m] of entries.sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(
      `  ${host}: BR ${m.firstByteMs ?? 'n/d'} (${m.outcome}${m.detail ? `: ${m.detail}` : ''})` +
        ` · Actions ${actions.get(host) ?? 'n/d'}`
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

/**
 * O aviso de que a medida voltou, só quando a parada foi avisada: o último aviso
 * (`lastAlertAt`) é mais novo que a medida anterior (`previousMeasuredAt`). Na rodada
 * seguinte a medida anterior já é a da volta, e o aviso não se repete.
 */
export function brazilProbeRecoveredEvent(
  previousMeasuredAt: string | null,
  now: string,
  lastAlertAt: string | null | undefined
): NotificationEventDTO | null {
  if (!previousMeasuredAt || !lastAlertAt) return null;
  const measured = Date.parse(previousMeasuredAt);
  if (!(Date.parse(lastAlertAt) > measured)) return null;
  return {
    type: 'BRAZIL_PROBE_RECOVERED',
    occurredAt: now,
    payload: {
      lastMeasuredAt: previousMeasuredAt,
      minutes: Math.floor((Date.parse(now) - measured) / 60_000),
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
