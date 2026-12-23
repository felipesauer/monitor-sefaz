import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { groupEvents } from '../format/group.js';
import { describeEvent } from '../format/labels.js';
import type { TextLimit } from '../format/text.js';
import type { Channel, ChannelMessage } from './Channel.js';

/**
 * Base dos canais que uma pessoa lê: as mudanças da mesma rodada vão juntas, no
 * que cabe em cada mensagem. Uma queda do SVRS são mais de 150 eventos, e um envio
 * por evento esbarrava no limite de taxa do canal e perdia quase todos.
 */
export abstract class TextChannel implements Channel {
  public abstract readonly name: string;
  /** Quanto texto cabe no corpo de uma mensagem. */
  protected abstract readonly limit: TextLimit;

  /** Manda uma mensagem com o título de `event` e o corpo `text`. */
  protected abstract post(
    event: NotificationEventDTO,
    text: string,
    deadline?: number
  ): Promise<void>;

  public send(event: NotificationEventDTO, deadline?: number): Promise<void> {
    return this.post(event, describeEvent(event), deadline);
  }

  public messages(events: readonly NotificationEventDTO[]): ChannelMessage[] {
    return groupEvents(events, this.limit).map((group) => ({
      events: group.events,
      send: (deadline) => this.post(group.event, group.text, deadline),
    }));
  }
}
