import { COLLECTION_STALE_AFTER_MS, type NotificationEventDTO } from '@monitor-sefaz/contracts';

/**
 * O aviso de que a coleta voltou, quando a rodada que estava no KV já tinha idade de coleta
 * parada (`COLLECTION_STALE`, que o Worker manda por essa mesma idade); senão, `null`.
 *
 * `writtenAt` é a hora em que a rodada nova foi gravada, e não a em que ela começou: até ali
 * o Worker ainda via a antiga e podia avisar da parada. Sem rodada anterior legível não há
 * idade, nem aviso.
 */
export function collectionRecoveredEvent(
  previousAt: string | null,
  writtenAt: number
): NotificationEventDTO | null {
  if (previousAt === null) return null;
  const stoppedMs = writtenAt - Date.parse(previousAt);
  if (!(stoppedMs >= COLLECTION_STALE_AFTER_MS)) return null;
  return {
    type: 'COLLECTION_RECOVERED',
    occurredAt: new Date(writtenAt).toISOString(),
    payload: { lastCollectionAt: previousAt, minutes: Math.floor(stoppedMs / 60_000) },
  };
}
