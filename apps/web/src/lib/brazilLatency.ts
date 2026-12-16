import type { BrazilLatencyDTO, HistoryPointDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';

/** Medida mais velha que isto não aparece: o Worker parou de responder. */
export const BRAZIL_LATENCY_MAX_AGE_MS = 2 * 60 * 60 * 1000;

/** Se a medida publicada passou de `BRAZIL_LATENCY_MAX_AGE_MS` (a sonda parou). */
export function isBrazilLatencyStale(
  file: BrazilLatencyDTO | null | undefined,
  now: number = Date.now()
): boolean {
  if (!file) return false;
  const measuredAt = Date.parse(file.measuredAt);
  return !Number.isFinite(measuredAt) || now - measuredAt > BRAZIL_LATENCY_MAX_AGE_MS;
}

/** Se o arquivo tem medida de algum serviço da lista ou, com `uf`, de algum documento da UF. */
export function coversAny(
  file: BrazilLatencyDTO | null | undefined,
  services: readonly ServiceStatusDTO[],
  uf?: string
): boolean {
  if (!file) return false;
  if (services.some((s) => s.id in file.services)) return true;
  return !!uf && Object.keys(file.services).some((id) => id.endsWith(`:${uf}`));
}

/**
 * A medida da coleta de um serviço: a do arquivo quando ele traz, senão a do
 * card, desde que o card não esteja já mostrando a de São Paulo.
 */
function collectorMs(file: BrazilLatencyDTO, s: ServiceStatusDTO): number | null {
  if (file.collector && s.id in file.collector) return file.collector[s.id] ?? null;
  return s.latencyFrom === undefined && s.latencyMs >= 0 ? s.latencyMs : null;
}

export interface BrazilLatencyRow {
  readonly serviceId: string;
  readonly document: string;
  /** Até o 1º byte, de São Paulo; null quando o servidor não respondeu ao Worker. */
  readonly fromBrazilMs: number | null;
  /** A medida da coleta (GitHub Actions, nos EUA). */
  readonly fromCollectorMs: number | null;
  /** Documento sem leitura de status: só se sabe se o servidor responde. */
  readonly noStatus?: boolean;
  /** O servidor só aceitou a conexão: `fromBrazilMs` é estimado por ela. */
  readonly estimated?: boolean;
  /** O servidor recusa a Cloudflare: `fromBrazilMs` veio de uma sonda Globalping no Brasil. */
  readonly globalping?: boolean;
}

/**
 * As linhas da UF: um serviço por linha, na ordem recebida, só os que o Worker
 * mediu; com `uf`, depois deles os documentos da UF que o arquivo traz sem
 * leitura de status. Vazio quando o arquivo falta ou está velho demais.
 */
export function brazilLatencyRows(
  file: BrazilLatencyDTO | null | undefined,
  services: readonly ServiceStatusDTO[],
  now: number = Date.now(),
  uf?: string
): BrazilLatencyRow[] {
  if (!file || isBrazilLatencyStale(file, now)) return [];
  const estimated = new Set(file.estimated ?? []);
  const globalping = new Set(file.globalping ?? []);
  const rows: BrazilLatencyRow[] = [];
  for (const s of services) {
    if (!(s.id in file.services)) continue;
    rows.push({
      serviceId: s.id,
      document: s.document,
      fromBrazilMs: file.services[s.id] ?? null,
      fromCollectorMs: collectorMs(file, s),
      ...(estimated.has(s.id) ? { estimated: true } : {}),
      ...(globalping.has(s.id) ? { globalping: true } : {}),
    });
  }
  if (uf) {
    const seen = new Set(services.map((s) => s.id));
    for (const [id, ms] of Object.entries(file.services)) {
      const [document, idUf] = id.split(':');
      if (idUf !== uf || seen.has(id) || !document) continue;
      rows.push({
        serviceId: id,
        document,
        fromBrazilMs: ms ?? null,
        fromCollectorMs: file.collector?.[id] ?? null,
        noStatus: true,
        ...(estimated.has(id) ? { estimated: true } : {}),
        ...(globalping.has(id) ? { globalping: true } : {}),
      });
    }
  }
  return rows;
}

/**
 * As 24 h de São Paulo de um serviço como pontos do gráfico de latência: um por
 * intervalo com medida, no meio dele. Intervalo sem medida não vira ponto, e o
 * gráfico quebra a linha ali.
 */
export function brazilHistoryPoints(
  file: BrazilLatencyDTO | null | undefined,
  serviceId: string
): HistoryPointDTO[] {
  const history = file?.history;
  const row = history?.index[serviceId];
  const values = row === undefined ? undefined : history?.series[row];
  const start = history ? Date.parse(history.start) : NaN;
  if (!history || !values || !Number.isFinite(start)) return [];
  const step = history.stepMinutes * 60_000;
  const points: HistoryPointDTO[] = [];
  values.forEach((ms, i) => {
    if (ms === null) return;
    points.push({
      timestamp: new Date(start + i * step + step / 2).toISOString(),
      state: 'OPERATIONAL',
      cStat: null,
      latencyMs: ms,
    });
  });
  return points;
}
