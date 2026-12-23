import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, labelForEvent } from './labels.js';
import { fitText, type TextLimit, utf8Bytes } from './text.js';

/** O texto aceita 4096, contados aqui em bytes; a folga é do título. */
export const GOOGLE_CHAT_LIMIT: TextLimit = { max: 4000, size: utf8Bytes };

/** Payload de webhook de espaço do Google Chat (mensagem de texto). */
export interface GoogleChatPayload {
  text: string;
}

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function googleChatMessage(event: NotificationEventDTO, text: string): GoogleChatPayload {
  return { text: `*${labelForEvent(event).title}*\n${fitText(text, GOOGLE_CHAT_LIMIT)}` };
}

/**
 * Formata um evento como mensagem do Google Chat (função pura). O Chat usa a
 * própria marcação: `*negrito*`, como o Telegram.
 */
export function toGoogleChatPayload(event: NotificationEventDTO): GoogleChatPayload {
  return googleChatMessage(event, describeEvent(event));
}
