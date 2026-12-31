import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  notificationEventSchema,
  notifierStateSchema,
  type NotificationEventDTO,
  type NotifierStateDTO,
} from '@monitor-sefaz/contracts';
import {
  pendingToRetry,
  type Notifier,
  type NotifyResult,
  type PendingDelivery,
  type StateOf,
} from '@monitor-sefaz/notifier';
import type { NoteReminders } from './noteReminders.js';
import type { SourceAlerts, SourceDegradedRounds } from './sourceAlerts.js';
import { isRecord } from './stateFile.js';

/** O `notifier-state.json`: o estado do contrato e o que só a coleta usa. */
export interface CollectorNotifierState extends NotifierStateDTO {
  /** Último SOURCE_DEGRADED entregue de cada fonte, para não repetir a cada coleta. */
  readonly sourceDegradedAlertedAt?: SourceAlerts;
  /** Há quantas coletas seguidas cada fonte está degradada, para avisar só na que persiste. */
  readonly sourceDegradedRounds?: SourceDegradedRounds;
  /** Os lembretes de data de Nota Técnica já dados, para cada um sair uma vez só. */
  readonly noteReminders?: NoteReminders;
  /**
   * Avisos que algum canal não recebeu, para a próxima coleta tentar de novo. O arquivo é
   * publicado no Pages: aqui só entram o nome do canal e o evento, que já é público.
   */
  readonly pending?: readonly PendingDelivery[];
}

function parsePending(raw: unknown): PendingDelivery[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((item) => {
    const event = notificationEventSchema.safeParse(item.event);
    const channels = Array.isArray(item.channels)
      ? item.channels.filter((c): c is string => typeof c === 'string')
      : [];
    return event.success && channels.length > 0 ? [{ event: event.data, channels }] : [];
  });
}

/** Lê o estado da coleta anterior; ausente ou ilegível, nada foi avisado ainda. */
export function loadNotifierState(path: string): CollectorNotifierState {
  if (!existsSync(path)) return { lastDigestDate: null };
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const state = notifierStateSchema.parse(raw);
    if (!isRecord(raw)) return state;
    const alerts = raw.sourceDegradedAlertedAt;
    const rounds = raw.sourceDegradedRounds;
    const reminders = raw.noteReminders;
    const pending = parsePending(raw.pending);
    return {
      ...state,
      ...(isRecord(alerts)
        ? {
            sourceDegradedAlertedAt: Object.fromEntries(
              Object.entries(alerts).filter((entry): entry is [string, string] => {
                return typeof entry[1] === 'string';
              })
            ),
          }
        : {}),
      ...(isRecord(rounds)
        ? {
            sourceDegradedRounds: Object.fromEntries(
              Object.entries(rounds).filter((entry): entry is [string, number] =>
                Number.isInteger(entry[1])
              )
            ),
          }
        : {}),
      ...(isRecord(reminders)
        ? {
            noteReminders: Object.fromEntries(
              Object.entries(reminders).filter((entry): entry is [string, string] => {
                return typeof entry[1] === 'string';
              })
            ),
          }
        : {}),
      ...(pending.length > 0 ? { pending } : {}),
    };
  } catch {
    return { lastDigestDate: null };
  }
}

export function saveNotifierState(path: string, state: CollectorNotifierState): void {
  writeFileSync(path, JSON.stringify(state, null, 2));
}

/**
 * Entrega os avisos desta coleta e tenta de novo os que a anterior deixou no arquivo de
 * estado, só nos canais que falharam. O que continuar sem entrega volta para o arquivo, que
 * é gravado já aqui: um erro nos avisos seguintes não pode repetir os que saíram.
 */
export async function notifyWithPending(
  notifier: Notifier,
  path: string,
  events: readonly NotificationEventDTO[],
  stateOf: StateOf,
  now: number,
  warn: (line: string) => void = (line) => console.warn(line)
): Promise<{ state: CollectorNotifierState; result: NotifyResult; retried: number }> {
  const { pending, ...state } = loadNotifierState(path);
  const { retry, dropped } = pendingToRetry(pending ?? [], stateOf, now);
  for (const line of dropped) warn(line);
  const result = await notifier.notify(events, retry);
  const next = { ...state, ...(result.undelivered ? { pending: result.undelivered } : {}) };
  if (pending || next.pending) saveNotifierState(path, next);
  return { state: next, result, retried: retry.length };
}

/** Deixa para a próxima coleta o que outro passo (o das notícias) não entregou. */
export function addPending(path: string, undelivered: readonly PendingDelivery[]): void {
  if (undelivered.length === 0) return;
  const state = loadNotifierState(path);
  saveNotifierState(path, { ...state, pending: [...(state.pending ?? []), ...undelivered] });
}
