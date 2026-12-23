import type { NotificationEventDTO, NotificationEventType } from '@monitor-sefaz/contracts';
import { isSlowdown, labelForEvent } from './labels.js';
import { eventText, linksIn } from './link.js';
import { fitText, type TextLimit, utf8Bytes } from './text.js';
import { withTime } from './time.js';

/** Acima de 4096 bytes o ntfy troca a mensagem por um anexo; a folga é da hora. */
export const NTFY_LIMIT: TextLimit = { max: 4000, size: utf8Bytes };

/** Corpo da publicação em JSON do ntfy (POST na raiz do servidor). */
export interface NtfyPayload {
  topic: string;
  title: string;
  message: string;
  /** De 1 a 5; 3 é a normal e 4 fura o modo silencioso de alguns aparelhos. */
  priority: number;
  /** O que abre ao tocar na notificação. */
  click?: string;
}

const HIGH_PRIORITY: ReadonlySet<NotificationEventType> = new Set(['SERVICE_DOWN', 'NFSE_DOWN']);

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function ntfyMessage(event: NotificationEventDTO, topic: string, text: string): NtfyPayload {
  // Com mais de um endereço, tocar no aviso não teria um só para abrir: eles ficam no texto.
  const links = linksIn(text);
  return {
    topic,
    title: labelForEvent(event).title,
    message: withTime(fitText(text, NTFY_LIMIT), event.occurredAt),
    priority: HIGH_PRIORITY.has(event.type) && !isSlowdown(event) ? 4 : 3,
    ...(links.length === 1 ? { click: links[0] } : {}),
  };
}

/** Formata um evento como publicação do ntfy (função pura). Queda vai com prioridade alta; lentidão, não. */
export function toNtfyPayload(event: NotificationEventDTO, topic: string): NtfyPayload {
  return ntfyMessage(event, topic, eventText(event));
}
