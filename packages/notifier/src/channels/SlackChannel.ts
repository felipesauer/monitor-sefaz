import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { SLACK_LIMIT, slackMessage } from '../format/slack.js';
import { postJson, type DeliveryOptions } from './Channel.js';
import { TextChannel } from './TextChannel.js';

/** Entrega eventos a um Incoming Webhook do Slack (attachment por evento). */
export class SlackChannel extends TextChannel {
  public readonly name = 'slack';
  protected readonly limit = SLACK_LIMIT;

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
    await postJson(this.webhookUrl, slackMessage(event, text), { ...this.opts, deadline });
  }
}
