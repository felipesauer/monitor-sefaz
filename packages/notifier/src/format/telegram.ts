import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { labelForEvent } from './labels.js';
import { eventText, LINK_TEXT, renderText } from './link.js';
import { escapeMarkup, fitText, type TextLimit } from './text.js';
import { withTime } from './time.js';

/** O modo HTML só exige escapar `&`, `<` e `>`; `_`, `*` e `[` passam como texto. */
const render = (text: string): string =>
  renderText(
    text,
    (url) => `<a href="${escapeMarkup(url).replace(/"/g, '&quot;')}">${LINK_TEXT}</a>`,
    escapeMarkup
  );

/** A mensagem aceita 4096 caracteres; a folga é do título e da hora. Conta o texto já escapado. */
export const TELEGRAM_LIMIT: TextLimit = { max: 4000, size: (text) => render(text).length };

/** Payload do método sendMessage da Bot API do Telegram. */
export interface TelegramPayload {
  chat_id: string;
  text: string;
  parse_mode: 'HTML';
}

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function telegramMessage(
  event: NotificationEventDTO,
  chatId: string,
  text: string
): TelegramPayload {
  const label = labelForEvent(event);
  const body = withTime(render(fitText(text, TELEGRAM_LIMIT)), event.occurredAt);
  return {
    chat_id: chatId,
    text: `<b>${escapeMarkup(label.title)}</b>\n${body}`,
    parse_mode: 'HTML',
  };
}

/**
 * Formata um evento como mensagem HTML do Telegram (função pura). No modo
 * Markdown, um `_` solto no título de uma Nota Técnica fazia a API responder 400.
 */
export function toTelegramPayload(event: NotificationEventDTO, chatId: string): TelegramPayload {
  return telegramMessage(event, chatId, eventText(event));
}
