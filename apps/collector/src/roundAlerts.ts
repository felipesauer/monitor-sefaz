import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { utcDate, type NotifyResult, type PendingDelivery } from '@monitor-sefaz/notifier';
import type { CollectorNotifierState } from './notifierState.js';
import type { SourceAlertPlan } from './sourceAlerts.js';

/** Os avisos da coleta que não são de um serviço, prontos para enviar. */
export interface RoundAlerts {
  /** O resumo diário, quando chegou a hora dele. */
  readonly digest: NotificationEventDTO | null;
  /** A sonda de São Paulo, que parou ou voltou. */
  readonly brazilProbe: NotificationEventDTO | null;
  /** As fontes oficiais que degradaram ou voltaram. */
  readonly sources: SourceAlertPlan;
}

/** Os avisos que a próxima coleta não monta de novo. */
const SENT_ONCE = new Set<string>(['SOURCE_RECOVERED', 'BRAZIL_PROBE_RECOVERED']);

/**
 * Envia o resumo diário, a sonda e as fontes, um por vez, para saber se CADA um foi
 * entregue, e devolve o estado a gravar (o mesmo objeto, se nada mudou).
 *
 * O canal que falhou fica em `pending`, para a próxima coleta tentar só nele. O aviso que não
 * chegou a NENHUM canal não entra ali: ele não é marcado como enviado, a próxima coleta o monta
 * de novo, e guardá-lo também o mandaria em dobro. A exceção são as voltas (`SENT_ONCE`), que
 * saem uma vez só, porque a coleta seguinte já não vê a parada.
 */
export async function sendRoundAlerts(
  notify: (events: readonly NotificationEventDTO[]) => Promise<NotifyResult>,
  { digest, brazilProbe, sources }: RoundAlerts,
  state: CollectorNotifierState,
  now: string
): Promise<CollectorNotifierState> {
  let next = state;
  const pending: PendingDelivery[] = [];
  /** `true` se algum canal recebeu, ou se nenhum o quer (`NOTIFY_EVENTS`): não há o que repetir. */
  const deliver = async (event: NotificationEventDTO): Promise<boolean> => {
    const { sent, failed, undelivered = [] } = await notify([event]);
    if (sent > 0 || SENT_ONCE.has(event.type)) pending.push(...undelivered);
    return sent > 0 || failed === 0;
  };

  // Se todos os canais falharam, o dia não conta como enviado, e uma próxima rodada do
  // mesmo dia tenta de novo.
  if (digest) {
    if (await deliver(digest)) {
      next = { ...next, lastDigestDate: utcDate(new Date(now)) };
    } else {
      console.warn(
        'Digest não entregue a nenhum canal; não marcado como enviado (tentará de novo).'
      );
    }
  }

  // Sonda de São Paulo: avisa uma vez por parada (e lembra a cada 6 h) e uma vez na volta.
  if (brazilProbe && (await deliver(brazilProbe)) && brazilProbe.type === 'BRAZIL_PROBE_STALE') {
    next = { ...next, brazilProbeAlertedAt: now };
  }

  // Fonte oficial degradada: avisa depois de meia hora assim e lembra a cada 6 h.
  const alertedAt: Record<string, string> = { ...state.sourceDegradedAlertedAt };
  for (const event of sources.events) {
    if (await deliver(event)) alertedAt[event.source!] = now;
  }
  for (const source of sources.recovered) {
    console.log(`Fonte ${source} voltou ao normal.`);
    delete alertedAt[source];
  }
  if (JSON.stringify(alertedAt) !== JSON.stringify(state.sourceDegradedAlertedAt ?? {})) {
    next = { ...next, sourceDegradedAlertedAt: alertedAt };
  }
  if (JSON.stringify(sources.rounds) !== JSON.stringify(state.sourceDegradedRounds ?? {})) {
    next = { ...next, sourceDegradedRounds: sources.rounds };
  }

  return pending.length > 0 ? { ...next, pending: [...(next.pending ?? []), ...pending] } : next;
}
