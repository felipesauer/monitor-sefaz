import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { toGoogleChatPayload } from '../format/googleChat.js';
import { postJson, type Channel, type DeliveryOptions } from './Channel.js';

/**
 * Entrega eventos a um espaço do Google Chat pelo webhook do espaço
 * (Apps e integrações > Webhooks). A URL já traz a chave e o token.
 */
export class GoogleChatChannel implements Channel {
  public readonly name = 'google-chat';

  constructor(
    private readonly webhookUrl: string,
    private readonly opts: DeliveryOptions = {}
  ) {}

  public async send(event: NotificationEventDTO): Promise<void> {
    await postJson(this.webhookUrl, toGoogleChatPayload(event), this.opts);
  }
}
