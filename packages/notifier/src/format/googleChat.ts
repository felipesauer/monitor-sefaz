import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, labelForEvent } from './labels.js';

/** Payload de webhook de espaço do Google Chat (mensagem de texto). */
export interface GoogleChatPayload {
  text: string;
}

/**
 * Formata um evento como mensagem do Google Chat (função pura). O Chat usa a
 * própria marcação: `*negrito*`, como o Telegram.
 */
export function toGoogleChatPayload(event: NotificationEventDTO): GoogleChatPayload {
  return { text: `*${labelForEvent(event).title}*\n${describeEvent(event)}` };
}
