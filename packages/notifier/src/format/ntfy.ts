import type { NotificationEventDTO, NotificationEventType } from '@monitor-sefaz/contracts';
import { describeEvent, labelFor } from './labels.js';

/** Corpo da publicação em JSON do ntfy (POST na raiz do servidor). */
export interface NtfyPayload {
  topic: string;
  title: string;
  message: string;
  /** De 1 a 5; 3 é a normal e 4 fura o modo silencioso de alguns aparelhos. */
  priority: number;
}

const HIGH_PRIORITY: ReadonlySet<NotificationEventType> = new Set(['SERVICE_DOWN', 'NFSE_DOWN']);

/** Formata um evento como publicação do ntfy (função pura). Queda vai com prioridade alta. */
export function toNtfyPayload(event: NotificationEventDTO, topic: string): NtfyPayload {
  return {
    topic,
    title: labelFor(event.type).title,
    message: describeEvent(event),
    priority: HIGH_PRIORITY.has(event.type) ? 4 : 3,
  };
}
