import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import type { Channel } from './channels/Channel.js';
import { toDeliveryError, type DeliveryFailure } from './channels/DeliveryError.js';
import type { NotifierConfig } from './config.js';

/** Resultado do fan-out: quantas entregas deram certo/erraram. */
export interface NotifyResult {
  readonly sent: number;
  readonly failed: number;
  /** Quem falhou e por quê, sem URL nem token; ausente quando nada falhou. */
  readonly failures?: readonly DeliveryFailure[];
}

/**
 * Orquestra a entrega dos eventos aos canais configurados. Faz o produto
 * eventos × canais e envia tudo em paralelo de forma isolada: uma falha (canal
 * fora do ar, URL inválida) é contabilizada mas NÃO interrompe as demais entregas.
 *
 * Sem canais configurados, `notify` é no-op: o pipeline de coleta segue idêntico
 * quando ninguém habilitou notificação.
 */
export class Notifier {
  constructor(private readonly config: NotifierConfig) {}

  /** Há ao menos um canal ativo? Útil para pular trabalho quando desligado. */
  public get enabled(): boolean {
    return this.config.channels.length > 0;
  }

  /** Erros de configuração a pôr no log (veja `NotifierConfig.warnings`). */
  public get warnings(): readonly string[] {
    return this.config.warnings ?? [];
  }

  public async notify(events: readonly NotificationEventDTO[]): Promise<NotifyResult> {
    const { channels, eventFilter } = this.config;
    if (channels.length === 0 || events.length === 0) {
      return { sent: 0, failed: 0 };
    }

    const selected = eventFilter ? events.filter((e) => eventFilter.has(e.type)) : events;

    let sent = 0;
    let failed = 0;
    const failures = new Map<string, DeliveryFailure>();
    const deliver = async (channel: Channel, event: NotificationEventDTO): Promise<void> => {
      try {
        await channel.send(event);
        sent += 1;
      } catch (err) {
        failed += 1;
        const { message: reason, status } = toDeliveryError(err, 'falha no envio');
        const key = `${channel.name} ${reason}`;
        failures.set(key, {
          channel: channel.name,
          reason,
          ...(status === undefined ? {} : { status }),
          events: (failures.get(key)?.events ?? 0) + 1,
        });
      }
    };

    await Promise.all(selected.flatMap((event) => channels.map((c) => deliver(c, event))));
    return { sent, failed, ...(failed > 0 ? { failures: [...failures.values()] } : {}) };
  }
}
