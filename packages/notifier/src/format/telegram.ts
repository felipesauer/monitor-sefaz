import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, labelForEvent } from './labels.js';
import { fitText, type TextLimit } from './text.js';

/** A mensagem aceita 4096 caracteres; a folga é do título. Conta o texto já escapado. */
export const TELEGRAM_LIMIT: TextLimit = { max: 4000, size: (text) => escapeHtml(text).length };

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

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function telegramMessage(
  event: NotificationEventDTO,
  chatId: string,
  text: string
): TelegramPayload {
  const label = labelForEvent(event);
  return {
    chat_id: chatId,
    text: `<b>${escapeHtml(label.title)}</b>\n${escapeHtml(fitText(text, TELEGRAM_LIMIT))}`,
    parse_mode: 'HTML',
  };
}

/**
 * Formata um evento como mensagem HTML do Telegram (função pura). No modo
 * Markdown, um `_` solto no título de uma Nota Técnica fazia a API responder 400.
 */
export function toTelegramPayload(event: NotificationEventDTO, chatId: string): TelegramPayload {
  return telegramMessage(event, chatId, describeEvent(event));
}
