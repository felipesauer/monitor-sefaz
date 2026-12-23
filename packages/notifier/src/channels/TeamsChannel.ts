import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { TEAMS_LIMIT, teamsMessage } from '../format/teams.js';
import { postJson, type DeliveryOptions } from './Channel.js';
import { TextChannel } from './TextChannel.js';

/**
 * Entrega eventos ao Microsoft Teams pelo webhook de um fluxo do Workflows
 * ("Postar em um canal quando uma solicitação de webhook for recebida"), com um
 * Adaptive Card por evento. Os Incoming Webhooks antigos do Office 365 foram
 * aposentados pela Microsoft; o fluxo aceita o mesmo formato de mensagem.
 */
export class TeamsChannel extends TextChannel {
  public readonly name = 'teams';
  protected readonly limit = TEAMS_LIMIT;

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
    await postJson(this.webhookUrl, teamsMessage(event, text), { ...this.opts, deadline });
  }
}
