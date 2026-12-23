import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { webhookSignatureHeaders } from '../signature.js';
import { postJson, type Channel, type DeliveryOptions } from './Channel.js';

/**
 * Webhook genérico: envia o próprio NotificationEvent como JSON cru, deixando a
 * formatação para o consumidor. Útil para integrações que não são Discord/Slack/
 * Telegram (um endpoint próprio, um n8n, etc.). Com `secret`, cada envio leva os
 * headers de assinatura HMAC-SHA256 (veja `signature.ts`); sem ele, sai sem
 * assinatura, como antes.
 */
export class WebhookChannel implements Channel {
  public readonly name = 'webhook';

  constructor(
    private readonly url: string,
    private readonly opts: DeliveryOptions = {},
    private readonly secret?: string
  ) {}

  public async send(event: NotificationEventDTO, deadline?: number): Promise<void> {
    const secret = this.secret;
    const now = this.opts.now ?? Date.now;
    await postJson(
      this.url,
      event,
      { ...this.opts, deadline },
      secret ? (body) => webhookSignatureHeaders(secret, body, now()) : undefined
    );
  }
}
