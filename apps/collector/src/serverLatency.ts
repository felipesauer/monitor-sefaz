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

/**
 * Troca o tempo do servidor pela medida de São Paulo (mediana da última hora
 * daquele host, `latencyFrom: 'sao-paulo'`), mas só para os hosts que
 * responderam ao Worker NESTA rodada: um servidor que passou a recusar a
 * Cloudflare volta à medida da coleta, em vez de ficar com a mediana antiga.
 * Sem medida de São Paulo nesta rodada, nada muda.
 */
export function applyBrazilLatency(
  services: ServiceStatusDTO[],
  hostOf: (s: ServiceStatusDTO) => string | null,
  answeredNow: ReadonlySet<string>,
  hourMedian: (host: string) => number | null
): ServiceStatusDTO[] {
  return services.map((s) => {
    const host = hostOf(s);
    const median = host && answeredNow.has(host) ? hourMedian(host) : null;
    return median === null
      ? s
      : { ...s, latencyMs: median, latencyKind: 'server', latencyFrom: 'sao-paulo' };
  });
}
