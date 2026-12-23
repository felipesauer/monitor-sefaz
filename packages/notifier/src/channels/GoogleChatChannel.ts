import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { GOOGLE_CHAT_LIMIT, googleChatMessage } from '../format/googleChat.js';
import { postJson, type DeliveryOptions } from './Channel.js';
import { TextChannel } from './TextChannel.js';

/**
 * Entrega eventos a um espaço do Google Chat pelo webhook do espaço
 * (Apps e integrações > Webhooks). A URL já traz a chave e o token.
 */
export class GoogleChatChannel extends TextChannel {
  public readonly name = 'google-chat';
  protected readonly limit = GOOGLE_CHAT_LIMIT;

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
    await postJson(this.webhookUrl, googleChatMessage(event, text), { ...this.opts, deadline });
  }
}
