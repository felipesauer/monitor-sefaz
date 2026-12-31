import {
  brasiliaDay,
  countsAsIncident,
  isUp,
  type NotificationEventDTO,
} from '@monitor-sefaz/contracts';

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

/** Publicações (Nota Técnica e Ajuste SINIEF) seguem relevantes mesmo após uma queda curta do canal. */
export const PENDING_PUBLICATION_MAX_AGE_MS = 3 * 24 * 60 * 60_000;

function maxAgeFor(type: NotificationEventDTO['type']): { ms: number; label: string } {
  // O lembrete de Nota Técnica também, mas só até o fim do dia (`isStaleReminder`).
  if (
    type === 'TECHNICAL_NOTE' ||
    type === 'TECHNICAL_NOTE_REMINDER' ||
    type === 'OFFICIAL_PUBLICATION'
  ) {
    return { ms: PENDING_PUBLICATION_MAX_AGE_MS, label: '3 dias' };
  }
  return { ms: PENDING_MAX_AGE_MS, label: '1 h' };
}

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
 * O lembrete de Nota Técnica diz "amanhã" ou "daqui a 7 dias": só vale no dia de Brasília em
 * que saiu. Um dia depois, a conta estaria errada, e o lembrete seguinte já vem.
 */
function isStaleReminder({ type, occurredAt }: NotificationEventDTO, now: number): boolean {
  return (
    type === 'TECHNICAL_NOTE_REMINDER' && brasiliaDay(Date.parse(occurredAt)) !== brasiliaDay(now)
  );
}

/**
 * O que tentar de novo do que a rodada anterior não entregou (`NotifyResult.undelivered`),
 * para passar ao `Notifier.notify`. Cai o que é velho demais e o que já não vale, e
 * `dropped` traz uma linha de log por canal e motivo. A queda que virou lentidão sai como
 * lentidão, porque essa mudança não gera aviso novo. Os outros saem como foram, com a hora
 * deles: o que mudou depois tem o próprio aviso. Função pura.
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
    const maxAge = maxAgeFor(event.type);
    if (!(now - Date.parse(event.occurredAt) <= maxAge.ms)) {
      drop(channels, `tem mais de ${maxAge.label}`);
    } else if (isStaleReminder(event, now)) {
      drop(channels, 'o lembrete era de outro dia');
    } else if (state && !stillHolds(event, state)) {
      drop(channels, 'o serviço já mudou de estado');
    } else if (event.type === 'SERVICE_DOWN' && state && event.currentState !== state) {
      retry.push({ event: { ...event, currentState: state, cStat: null }, channels });
    } else {
      retry.push({ event, channels });
    }
  }
  return { retry, dropped: [...dropped].map(([line, count]) => `${line} (${count})`) };
}
