import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, labelForEvent } from './labels.js';

/** Payload do método sendMessage da Bot API do Telegram. */
export interface TelegramPayload {
  chat_id: string;
  text: string;
  parse_mode: 'HTML';
}

/** O modo HTML só exige escapar estes três; `_`, `*` e `[` passam como texto. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Formata um evento como mensagem HTML do Telegram (função pura). No modo
 * Markdown, um `_` solto no título de uma Nota Técnica fazia a API responder 400.
 */
export function toTelegramPayload(event: NotificationEventDTO, chatId: string): TelegramPayload {
  const label = labelForEvent(event);
  return {
    chat_id: chatId,
    text: `<b>${escapeHtml(label.title)}</b>\n${escapeHtml(describeEvent(event))}`,
    parse_mode: 'HTML',
  };
}
