import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { labelForEvent } from './labels.js';
import { angleLink, eventText, renderText } from './link.js';
import { characters, escapeMarkup, fitText, type TextLimit } from './text.js';

/** No Slack, `&`, `<` e `>` são da marcação e vão escapados, inclusive dentro da URL. */
const render = (text: string): string =>
  renderText(text, (url) => angleLink(escapeMarkup(url)), escapeMarkup);

/** O Slack recomenda até 4000 caracteres de texto. Conta o texto já escapado. */
export const SLACK_LIMIT: TextLimit = { max: 4000, size: (text) => characters(render(text)) };

/** Payload de Incoming Webhook do Slack (attachment com barra colorida). */
export interface SlackPayload {
  attachments: Array<{
    color: string;
    title: string;
    text: string;
    ts: number;
  }>;
}

/** Converte cor RGB inteiro para hex `#rrggbb` (formato que o Slack espera). */
function toHex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function slackMessage(event: NotificationEventDTO, text: string): SlackPayload {
  const label = labelForEvent(event);
  return {
    attachments: [
      {
        color: toHex(label.color),
        title: label.title,
        text: render(fitText(text, SLACK_LIMIT)),
        // Slack usa epoch em segundos; occurredAt é ISO. Guarda contra data
        // inválida (Date.parse → NaN viraria "ts":null no JSON): cai em 0.
        ts: Number.isNaN(Date.parse(event.occurredAt))
          ? 0
          : Math.floor(Date.parse(event.occurredAt) / 1000),
      },
    ],
  };
}

/** Formata um evento como attachment do Slack (função pura). */
export function toSlackPayload(event: NotificationEventDTO): SlackPayload {
  return slackMessage(event, eventText(event));
}
