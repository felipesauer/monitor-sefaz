import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { DEFAULT_MAX_TOTAL_MS, type Channel, type ChannelMessage } from './channels/Channel.js';
import { DeliveryError, toDeliveryError, type DeliveryFailure } from './channels/DeliveryError.js';
import type { NotifierConfig } from './config.js';

/** Resultado do fan-out: quantos eventos cada canal entregou ou perdeu, somados. */
export interface NotifyResult {
  readonly sent: number;
  readonly failed: number;
  /** Quem falhou e por quê, sem URL nem token; ausente quando nada falhou. */
  readonly failures?: readonly DeliveryFailure[];
}

/**
 * Envios simultâneos num canal que recebe um por evento (o webhook genérico). Um
 * por vez não caberia no teto de tempo numa queda grande; todos juntos, como era,
 * derrubavam quem tem limite de taxa.
 */
const SINGLE_EVENT_CONCURRENCY = 4;
/** Folga para o canal dizer o próprio motivo antes de o teto o interromper. */
const DEADLINE_GRACE_MS = 100;

/**
 * Orquestra a entrega dos eventos aos canais configurados. Cada canal tem a sua
 * fila, e as filas andam em paralelo: uma falha, uma espera de limite de taxa ou um
 * canal travado não segura os outros, e nenhuma fila passa de `maxTotalMs`. Os
 * canais que uma pessoa lê juntam os eventos em poucas mensagens
 * (`Channel.messages`); `sent` e `failed` contam eventos, e não mensagens.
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

    const deadline = Date.now() + (this.config.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS);
    let sent = 0;
    let failed = 0;
    const failures = new Map<string, DeliveryFailure>();
    const recordFailure = (channel: Channel, err: unknown, events: number): void => {
      failed += events;
      const { message: reason, status } = toDeliveryError(err, 'falha no envio');
      const key = `${channel.name} ${reason}`;
      failures.set(key, {
        channel: channel.name,
        reason,
        ...(status === undefined ? {} : { status }),
        events: (failures.get(key)?.events ?? 0) + events,
      });
    };

    const drain = async (channel: Channel): Promise<void> => {
      const queue = messagesOf(channel, selected).values();
      const worker = async (): Promise<void> => {
        for (const message of queue) {
          try {
            await untilDeadline(message, deadline);
            sent += message.events.length;
          } catch (err) {
            recordFailure(channel, err, message.events.length);
          }
        }
      };
      const workers = channel.messages ? 1 : SINGLE_EVENT_CONCURRENCY;
      await Promise.all(Array.from({ length: workers }, worker));
    };

    await Promise.all(channels.map(drain));
    return { sent, failed, ...(failed > 0 ? { failures: [...failures.values()] } : {}) };
  }
}

/** As mensagens de um canal: as que ele junta, ou uma por evento. */
function messagesOf(channel: Channel, events: readonly NotificationEventDTO[]): ChannelMessage[] {
  return (
    channel.messages?.(events) ??
    events.map((event) => ({
      events: [event],
      send: (deadline) => channel.send(event, deadline),
    }))
  );
}

/** Envia a mensagem, sem esperar além do prazo mesmo que o canal o ignore. */
async function untilDeadline(message: ChannelMessage, deadline: number): Promise<void> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new DeliveryError('tempo esgotado');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new DeliveryError('tempo esgotado')),
      remaining + DEADLINE_GRACE_MS
    );
  });
  try {
    await Promise.race([message.send(deadline), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
