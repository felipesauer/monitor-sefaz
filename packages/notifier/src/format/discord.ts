import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, labelForEvent } from './labels.js';
import { characters, fitText, type TextLimit } from './text.js';

/** A descrição de um embed aceita 4096 caracteres. */
export const DISCORD_LIMIT: TextLimit = { max: 4096, size: characters };

/** Payload de webhook do Discord (subset que usamos: um embed). */
export interface DiscordPayload {
  embeds: Array<{
    title: string;
    description: string;
    color: number;
    timestamp: string;
    footer?: { text: string };
  }>;
}

/** A mensagem com o título de `event` e o corpo `text`, que pode juntar vários eventos. */
export function discordMessage(event: NotificationEventDTO, text: string): DiscordPayload {
  const label = labelForEvent(event);
  const footer = event.source !== undefined ? { text: `fonte: ${event.source}` } : undefined;
  return {
    embeds: [
      {
        title: label.title,
        description: fitText(text, DISCORD_LIMIT),
        color: label.color,
        timestamp: event.occurredAt,
        ...(footer ? { footer } : {}),
      },
    ],
  };
}

/** Formata um evento como embed do Discord (função pura). */
export function toDiscordPayload(event: NotificationEventDTO): DiscordPayload {
  return discordMessage(event, describeEvent(event));
}
