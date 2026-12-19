import { ServiceState } from '../domain/types.js';

/** O status de um autorizador, como o Monitor Nacional DF-e (SEFA-PR) publica. */
export interface SefaPrAuthorizerStatus {
  readonly authorizerId: string;
  /** `null` quando a SEFA-PR não sabe o estado (`unknown`) ou usa um rótulo novo. */
  readonly state: ServiceState | null;
  /** O cStat da consulta de status; `null` quando o autorizador não respondeu. */
  readonly cStat: number | null;
  /** Quando a sonda da SEFA-PR leu o autorizador (ISO 8601). */
  readonly updatedAt: string;
}

/**
 * Estado da SEFA-PR para o do monitor, pela legenda do próprio site: instável é
 * latência acima de 1,5 s, paralisado é o cStat 108 e fora é sem resposta ou
 * cStat 109. Rótulo desconhecido vira `null`, para o serviço ficar sem leitura
 * em vez de aparecer operacional por um estado que não entendemos.
 */
export function mapSefaPrState(state: string): ServiceState | null {
  switch (state) {
    case 'operational':
      return ServiceState.Operational;
    case 'degraded':
    case 'paused':
      return ServiceState.SlowDown;
    case 'unavailable':
    case 'maintenance':
      return ServiceState.Down;
    default:
      return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function toCStat(value: unknown): number | null {
  if (typeof value === 'string') return /^\d+$/.test(value) ? Number(value) : null;
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function toStatus(raw: unknown): SefaPrAuthorizerStatus[] {
  if (
    !isObject(raw) ||
    typeof raw.authorizerId !== 'string' ||
    typeof raw.state !== 'string' ||
    typeof raw.updatedAt !== 'string'
  ) {
    return [];
  }
  return [
    {
      authorizerId: raw.authorizerId,
      state: mapSefaPrState(raw.state),
      cStat: toCStat(raw.cstat),
      updatedAt: raw.updatedAt,
    },
  ];
}

/**
 * Lê o JSON de `GET /api/status?document=<DOC>&environment=<N>`. Lança quando a
 * resposta não é do documento ou do ambiente pedido: a API devolve a NF-e quando
 * não reconhece o parâmetro, e o monitor não pode publicar o status da NF-e como
 * se fosse o do BP-e, nem o de homologação como se fosse o de produção. Um
 * autorizador fora do formato é descartado, sem derrubar os demais.
 */
export class SefaPrParser {
  public parse(json: string, document: string, environment: number): SefaPrAuthorizerStatus[] {
    const payload: unknown = JSON.parse(json);
    if (!isObject(payload) || !Array.isArray(payload.authorizers)) {
      throw new Error('resposta da SEFA-PR em formato inesperado');
    }
    if (payload.document !== document) {
      throw new Error(
        `a SEFA-PR respondeu o documento ${String(payload.document)} em vez de ${document}`
      );
    }
    if (payload.environment !== environment) {
      throw new Error(
        `a SEFA-PR respondeu o ambiente ${String(payload.environment)} em vez de ${environment}`
      );
    }
    return payload.authorizers.flatMap(toStatus);
  }
}
