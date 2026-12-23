import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { averageLatency, isUp } from '@monitor-sefaz/contracts/lite';

/**
 * Fora do ar ou instável. "Sem dados" (ERROR) fica de fora: é a fonte do monitor
 * que não respondeu, e não diz nada sobre a SEFAZ (ADR-19).
 */
export const isFailing = (state: ServiceStateValue): boolean => !isUp(state) && state !== 'ERROR';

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
 * Conta a leitura a partir dos serviços. O `summary.json` e o `/api/v1/summary`
 * somam "sem leitura" em `failing`, então o site não os usa para isso.
 */
export function countStatus(services: readonly ServiceStatusDTO[]): StatusCounts {
  const up = services.filter((s) => isUp(s.state));
  const failing = services.filter((s) => isFailing(s.state)).length;
  const read = up.length + failing;
  return {
    total: services.length,
    operational: up.length,
    failing,
    unread: services.length - read,
    availability: read > 0 ? Number(((up.length / read) * 100).toFixed(1)) : null,
    avgLatencyMs: averageLatency(
      up.map((s) => s.latencyMs).filter((ms): ms is number => ms != null)
    ),
  };
}
