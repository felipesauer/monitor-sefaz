import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { DISCORD_LIMIT, discordMessage } from '../format/discord.js';
import { postJson, type DeliveryOptions } from './Channel.js';
import { TextChannel } from './TextChannel.js';

/** Entrega eventos a um webhook do Discord (embed por evento). */
export class DiscordChannel extends TextChannel {
  public readonly name = 'discord';
  protected readonly limit = DISCORD_LIMIT;

  constructor(
    private readonly webhookUrl: string,
    private readonly opts: DeliveryOptions = {}
  ) {
    super();
  }

  protected async post(
    event: NotificationEventDTO,
    text: string,
    deadline?: number
  ): Promise<void> {
    await postJson(this.webhookUrl, discordMessage(event, text), { ...this.opts, deadline });
  }
}
