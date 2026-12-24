import {
  isKnownStatusSource,
  summarizeServices,
  type ServiceStatusDTO,
  type SourceHealthDTO,
  type SummaryDTO,
} from '@monitor-sefaz/contracts';
import type { SourceHealth } from '@monitor-sefaz/core';

/**
 * Converte a saúde por fonte do consenso (core) para o DTO do contrato. O `source`
 * do core é o rótulo livre da fonte; no consenso padrão coincide com o enum
 * `statusSource` (`STATUS_SOURCES`). Fontes com rótulo fora do enum
 * são descartadas do diagnóstico (não quebram o summary).
 */
function toSourceHealthDTOs(sources: SourceHealth[]): SourceHealthDTO[] {
  return sources
    .filter((s): s is SourceHealth & { source: SourceHealthDTO['source'] } =>
      isKnownStatusSource(s.source)
    )
    .map((s) => ({
      source: s.source,
      official: s.official,
      collected: s.collected,
      expected: s.expected,
      coverage: s.coverage,
      degraded: s.degraded,
    }));
}

/** O `summary.json` da rodada: os totais e a saúde de cada fonte. */
export function buildSummary(
  services: ServiceStatusDTO[],
  generatedAt: string,
  sources?: SourceHealth[]
): SummaryDTO {
  return {
    environment: 'production',
    generatedAt,
    ...summarizeServices(services),
    ...(sources ? { sources: toSourceHealthDTOs(sources) } : {}),
  };
}
