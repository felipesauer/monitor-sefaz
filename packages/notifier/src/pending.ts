import { countsAsIncident, isUp, type NotificationEventDTO } from '@monitor-sefaz/contracts';

/**
 * Um evento e os canais que ainda não o receberam. É dado público (a coleta do Actions o
 * publica junto com os outros JSONs): só o nome do canal, nunca a URL nem o token.
 */
export interface PendingDelivery {
  readonly event: NotificationEventDTO;
  /** `Channel.name` de cada canal que falhou. */
  readonly channels: readonly string[];
}

/** Um aviso mais velho que isto não é mais tentado: chegaria tarde demais para ajudar. */
export const PENDING_MAX_AGE_MS = 60 * 60_000;

/**
 * O estado de agora do serviço de um evento (`DOWN` ou `OPERATIONAL` numa API da NFS-e), ou
 * `undefined` quando não há leitura ou o evento não é de um serviço.
 */
export type StateOf = (
  event: NotificationEventDTO
) => NonNullable<NotificationEventDTO['currentState']> | undefined;

/**
 * O evento ainda vale com o serviço neste estado? De lento para fora do ar sai um aviso
 * novo, então o de lentidão cai; de fora do ar para lento não sai, e o da queda segue.
 */
function stillHolds(
  { type, currentState }: NotificationEventDTO,
  now: NonNullable<ReturnType<StateOf>>
): boolean {
  switch (type) {
    case 'SERVICE_DOWN':
      return countsAsIncident(now) && !(currentState === 'SLOWDOWN' && now === 'DOWN');
    case 'NFSE_DOWN':
      return countsAsIncident(now);
    case 'SERVICE_RECOVERED':
    case 'NFSE_RECOVERED':
      return isUp(now);
    case 'CONTINGENCY_ENTERED':
      return now === 'CONTINGENCY';
    case 'CONTINGENCY_EXITED':
      return now !== 'CONTINGENCY';
    default:
      return true;
  }
}

/**
 * O que tentar de novo do que a rodada anterior não entregou (`NotifyResult.undelivered`),
 * para passar ao `Notifier.notify`. Cai o que é velho demais e o que já não vale, e
 * `dropped` traz uma linha de log por canal e motivo. O que ainda vale sai com o estado de
 * agora: a queda que virou lentidão é avisada como lentidão. Função pura.
 */
export function pendingToRetry(
  pending: readonly PendingDelivery[],
  stateOf: StateOf,
  now: number
): { retry: PendingDelivery[]; dropped: string[] } {
  const retry: PendingDelivery[] = [];
  const dropped = new Map<string, number>();
  const drop = (channels: readonly string[], reason: string): void => {
    for (const channel of channels) {
      const key = `${channel}: aviso não entregue descartado, ${reason}`;
      dropped.set(key, (dropped.get(key) ?? 0) + 1);
    }
  };

  for (const { event, channels } of pending) {
    const state = stateOf(event);
    if (!(now - Date.parse(event.occurredAt) <= PENDING_MAX_AGE_MS)) {
      drop(channels, 'tem mais de 1 h');
    } else if (state && !stillHolds(event, state)) {
      drop(channels, 'o serviço já mudou de estado');
    } else if (state && event.currentState && event.currentState !== state) {
      retry.push({ event: { ...event, currentState: state, cStat: null }, channels });
    } else {
      retry.push({ event, channels });
    }
  }
  return { retry, dropped: [...dropped].map(([line, count]) => `${line} (${count})`) };
}
