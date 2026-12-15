import type { BrazilLatencyDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';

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

/** Se o arquivo tem medida de algum serviço da lista (a UF entra na sonda). */
export function coversAny(
  file: BrazilLatencyDTO | null | undefined,
  services: readonly ServiceStatusDTO[]
): boolean {
  return !!file && services.some((s) => s.id in file.services);
}

export interface BrazilLatencyRow {
  readonly serviceId: string;
  readonly document: string;
  /** Até o 1º byte, de São Paulo; null quando o servidor não respondeu ao Worker. */
  readonly fromBrazilMs: number | null;
  /** A medida da coleta (GitHub Actions, nos EUA), a mesma dos cards. */
  readonly fromCollectorMs: number | null;
}

/**
 * As linhas da UF: um serviço por linha, na ordem recebida, só os que o Worker
 * mediu. Vazio quando o arquivo falta ou está velho demais.
 */
export function brazilLatencyRows(
  file: BrazilLatencyDTO | null | undefined,
  services: readonly ServiceStatusDTO[],
  now: number = Date.now()
): BrazilLatencyRow[] {
  if (!file || isBrazilLatencyStale(file, now)) return [];
  const rows: BrazilLatencyRow[] = [];
  for (const s of services) {
    if (!(s.id in file.services)) continue;
    rows.push({
      serviceId: s.id,
      document: s.document,
      fromBrazilMs: file.services[s.id] ?? null,
      fromCollectorMs: s.latencyMs >= 0 ? s.latencyMs : null,
    });
  }
  return rows;
}
