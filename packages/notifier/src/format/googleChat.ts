import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { labelForEvent } from './labels.js';
import { angleLink, eventText, plainAngle, renderText } from './link.js';
import { fitText, type TextLimit, utf8Bytes } from './text.js';
import { withTime } from './time.js';

const render = (text: string): string => renderText(text, angleLink, plainAngle);

/** O texto aceita 4096, contados aqui em bytes; a folga é do título e da hora. */
export const GOOGLE_CHAT_LIMIT: TextLimit = { max: 4000, size: (text) => utf8Bytes(render(text)) };

/** Payload de webhook de espaço do Google Chat (mensagem de texto). */
export interface GoogleChatPayload {
  text: string;
}

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function googleChatMessage(event: NotificationEventDTO, text: string): GoogleChatPayload {
  const body = withTime(render(fitText(text, GOOGLE_CHAT_LIMIT)), event.occurredAt);
  return { text: `*${labelForEvent(event).title}*\n${body}` };
}

/**
 * Formata um evento como mensagem do Google Chat (função pura). O Chat usa a
 * própria marcação: `*negrito*`, como o Telegram.
 */
export function toGoogleChatPayload(event: NotificationEventDTO): GoogleChatPayload {
  return googleChatMessage(event, eventText(event));
}
