/**
 * Experimento: compara a latência medida aqui (GitHub Actions, nos EUA) com a
 * medida pelo Worker a partir de um datacenter da Cloudflare na América do Sul
 * (`GET /probe/latency`). Por enquanto só registra no log; nada muda no que o
 * site mostra.
 */

interface HostMeasure {
  readonly tcpMs: number | null;
  readonly tlsMs: number | null;
  readonly outcome: string;
  readonly detail?: string;
}

export interface BrazilProbeReport {
  readonly measuredAt: string;
  readonly colo: string | null;
  readonly country: string | null;
  readonly hosts: Record<string, HostMeasure>;
}

export async function fetchBrazilProbe(
  workerUrl: string,
  timeoutMs = 30_000,
  fetchImpl: typeof fetch = fetch
): Promise<BrazilProbeReport | null> {
  try {
    const res = await fetchImpl(`${workerUrl.replace(/\/$/, '')}/probe/latency`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as BrazilProbeReport;
  } catch {
    return null;
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** Linhas de log: o resumo e, por host, Brasil × Actions. */
export function describeComparison(
  report: BrazilProbeReport,
  actions: ReadonlyMap<string, number>
): string[] {
  const entries = Object.entries(report.hosts);
  const ok = entries.filter(([, m]) => m.outcome === 'ok');
  const tlsError = entries.filter(([, m]) => m.outcome === 'tls-error');
  const tls = ok.map(([, m]) => m.tlsMs!).filter((v) => v !== null);
  const tcp = entries.map(([, m]) => m.tcpMs).filter((v): v is number => v !== null);
  const lines = [
    `Latência no Brasil (datacenter ${report.colo ?? '?'}, ${report.country ?? '?'}): ` +
      `${ok.length} de ${entries.length} hosts com TLS completo, ${tlsError.length} com erro de TLS; ` +
      `mediana TCP ${median(tcp) ?? '—'} ms, mediana TLS ${median(tls) ?? '—'} ms ` +
      `(Actions: mediana ${median([...actions.values()]) ?? '—'} ms)`,
  ];
  for (const [host, m] of entries.sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(
      `  ${host}: BR tcp ${m.tcpMs ?? '—'} tls ${m.tlsMs ?? '—'} (${m.outcome}${
        m.detail ? `: ${m.detail}` : ''
      }) · Actions ${actions.get(host) ?? '—'}`
    );
  }
  return lines;
}
