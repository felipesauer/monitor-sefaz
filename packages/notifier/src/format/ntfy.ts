import type { NotificationEventDTO, NotificationEventType } from '@monitor-sefaz/contracts';
import { describeEvent, isSlowdown, labelForEvent } from './labels.js';
import { fitText, type TextLimit, utf8Bytes } from './text.js';

/** Acima de 4096 bytes o ntfy troca a mensagem por um anexo. */
export const NTFY_LIMIT: TextLimit = { max: 4000, size: utf8Bytes };

/** Corpo da publicação em JSON do ntfy (POST na raiz do servidor). */
export interface NtfyPayload {
  topic: string;
  title: string;
  message: string;
  /** De 1 a 5; 3 é a normal e 4 fura o modo silencioso de alguns aparelhos. */
  priority: number;
}

const HIGH_PRIORITY: ReadonlySet<NotificationEventType> = new Set(['SERVICE_DOWN', 'NFSE_DOWN']);

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function ntfyMessage(event: NotificationEventDTO, topic: string, text: string): NtfyPayload {
  return {
    topic,
    title: labelForEvent(event).title,
    message: fitText(text, NTFY_LIMIT),
    priority: HIGH_PRIORITY.has(event.type) && !isSlowdown(event) ? 4 : 3,
  };
}

/** Formata um evento como publicação do ntfy (função pura). Queda vai com prioridade alta; lentidão, não. */
export function toNtfyPayload(event: NotificationEventDTO, topic: string): NtfyPayload {
  return ntfyMessage(event, topic, describeEvent(event));
}
