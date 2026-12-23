import { averageLatency, isUp } from './availability.js';
import type { ServiceStateValue, ServiceStatusDTO, SummaryDTO } from './schemas.js';

/**
 * Fora do ar ou instável. "Sem leitura" (`ERROR`) fica de fora: é a fonte do
 * monitor que não respondeu, e não diz nada sobre a SEFAZ.
 */
export function isFailing(state: ServiceStateValue | string): boolean {
  return !isUp(state) && state !== 'ERROR';
}

/** O resumo dos serviços, sem a hora, o ambiente e as fontes. */
export type ServiceSummary = Pick<
  SummaryDTO,
  'total' | 'operational' | 'failing' | 'availability' | 'avgLatencyMs'
> & {
  /** Serviços sem leitura: não contam como falha nem na disponibilidade. */
  unread: number;
  byDocument: SummaryDTO['byDocument'];
  byAuthorizer: SummaryDTO['byAuthorizer'];
};

interface Counts {
  total: number;
  operational: number;
  failing: number;
  unread: number;
  availability: number;
}

function count(services: readonly ServiceStatusDTO[]): Counts {
  const operational = services.filter((s) => isUp(s.state)).length;
  const failing = services.filter((s) => isFailing(s.state)).length;
  const read = operational + failing;
  return {
    total: services.length,
    operational,
    failing,
    unread: services.length - read,
    availability: read === 0 ? 0 : Number(((operational / read) * 100).toFixed(1)),
  };
}

function groupBy(
  services: readonly ServiceStatusDTO[],
  keyOf: (s: ServiceStatusDTO) => string
): SummaryDTO['byDocument'] {
  const groups = new Map<string, ServiceStatusDTO[]>();
  for (const service of services) {
    const key = keyOf(service);
    const group = groups.get(key);
    if (group) group.push(service);
    else groups.set(key, [service]);
  }
  return [...groups.entries()]
    .map(([key, group]) => {
      const { total, operational, unread, availability } = count(group);
      return { key, total, operational, unread, availability };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * O resumo de uma leitura. É a única conta: a coleta, a API do self-host e o site
 * usam esta função, para os números não divergirem.
 */
export function summarizeServices(services: readonly ServiceStatusDTO[]): ServiceSummary {
  return {
    ...count(services),
    avgLatencyMs: averageLatency(
      services
        .filter((s) => isUp(s.state))
        .map((s) => s.latencyMs)
        .filter((ms): ms is number => ms != null)
    ),
    byDocument: groupBy(services, (s) => s.document),
    byAuthorizer: groupBy(services, (s) => s.authorizer),
  };
}
