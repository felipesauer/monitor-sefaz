import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';

/**
 * Troca a latência da fonte pela do servidor do autorizador: a mediana da última
 * hora do host do webservice, mas só para os hosts que responderam NESTA coleta
 * (um servidor que parou de responder não fica exibindo a mediana antiga). Quem
 * não tem medição mantém a latência da fonte, marcada como `source`.
 */
export function applyServerLatency(
  services: ServiceStatusDTO[],
  hostOf: (s: ServiceStatusDTO) => string | null,
  measuredNow: ReadonlyMap<string, number>,
  medians: ReadonlyMap<string, number>
): ServiceStatusDTO[] {
  return services.map((s) => {
    const host = hostOf(s);
    const median = host && measuredNow.has(host) ? medians.get(host) : undefined;
    return median === undefined
      ? { ...s, latencyKind: 'source' }
      : { ...s, latencyMs: median, latencyKind: 'server' };
  });
}
