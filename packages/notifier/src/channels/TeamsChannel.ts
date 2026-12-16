import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { toTeamsPayload } from '../format/teams.js';
import { postJson, type Channel, type DeliveryOptions } from './Channel.js';

/**
 * Entrega eventos ao Microsoft Teams pelo webhook de um fluxo do Workflows
 * ("Postar em um canal quando uma solicitação de webhook for recebida"), com um
 * Adaptive Card por evento. Os Incoming Webhooks antigos do Office 365 foram
 * aposentados pela Microsoft; o fluxo aceita o mesmo formato de mensagem.
 */
export class TeamsChannel implements Channel {
  public readonly name = 'teams';

  constructor(
    private readonly webhookUrl: string,
    private readonly opts: DeliveryOptions = {}
  ) {}

  public async send(event: NotificationEventDTO): Promise<void> {
    await postJson(this.webhookUrl, toTeamsPayload(event), this.opts);
  }
}
