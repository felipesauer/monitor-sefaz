import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { TELEGRAM_LIMIT, telegramMessage } from '../format/telegram.js';
import { postJson, type DeliveryOptions } from './Channel.js';
import { TextChannel } from './TextChannel.js';

/**
 * Entrega eventos via Bot API do Telegram (sendMessage). Precisa do token do bot
 * e do chat de destino; a URL do endpoint é derivada do token.
 */
export class TelegramChannel extends TextChannel {
  public readonly name = 'telegram';
  protected readonly limit = TELEGRAM_LIMIT;
  private readonly url: string;

  constructor(
    botToken: string,
    private readonly chatId: string,
    private readonly opts: DeliveryOptions = {}
  ) {
    super();
    this.url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  }

  protected async post(
    event: NotificationEventDTO,
    text: string,
    deadline?: number
  ): Promise<void> {
    await postJson(this.url, telegramMessage(event, this.chatId, text), {
      ...this.opts,
      deadline,
    });
  }
}
