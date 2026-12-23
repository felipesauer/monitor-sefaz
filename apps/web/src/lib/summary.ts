import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { summarizeServices } from '@monitor-sefaz/contracts/lite';

export { isFailing } from '@monitor-sefaz/contracts/lite';

/** O resumo de uma leitura, com o que falhou separado do que não foi lido. */
export interface StatusCounts {
  total: number;
  /** No ar, contando os que operam em contingência. */
  operational: number;
  failing: number;
  /** Sem leitura: a fonte não respondeu. */
  unread: number;
  /** Disponibilidade (0 a 100) entre os serviços lidos; null se nenhum foi lido. */
  availability: number | null;
  /** Tempo médio de acesso dos serviços no ar (ms); null sem medida. */
  avgLatencyMs: number | null;
}

/**
 * Conta a leitura com a mesma função da coleta e da API. A diferença é a tela poder
 * dizer que não há disponibilidade (null) quando nenhum serviço foi lido.
 */
export function countStatus(services: readonly ServiceStatusDTO[]): StatusCounts {
  const { total, operational, failing, unread, availability, avgLatencyMs } =
    summarizeServices(services);
  return {
    total,
    operational,
    failing,
    unread,
    availability: total > unread ? availability : null,
    avgLatencyMs,
  };
}
