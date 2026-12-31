import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { DEFAULT_MAX_TOTAL_MS, type Channel, type ChannelMessage } from './channels/Channel.js';
import { DeliveryError, toDeliveryError, type DeliveryFailure } from './channels/DeliveryError.js';
import type { NotifierConfig } from './config.js';
import type { PendingDelivery } from './pending.js';

/** Resultado do fan-out: quantos eventos cada canal entregou ou perdeu, somados. */
export interface NotifyResult {
  readonly sent: number;
  readonly failed: number;
  /** Quem falhou e por quê, sem URL nem token; ausente quando nada falhou. */
  readonly failures?: readonly DeliveryFailure[];
  /**
   * O que não chegou e a que canais, para tentar de novo na rodada seguinte (veja
   * `pendingToRetry`). Fica de fora o que só a configuração resolve, como o canal que
   * redireciona; ausente quando não há nada a tentar.
   */
  readonly undelivered?: readonly PendingDelivery[];
}

/**
 * Envios simultâneos num canal que recebe um por evento (o webhook genérico). Um
 * por vez não caberia no teto de tempo numa queda grande; todos juntos, como era,
 * derrubavam quem tem limite de taxa.
 */
const SINGLE_EVENT_CONCURRENCY = 4;
/**
 * Parte final do teto em que nenhum envio começa. Um cortado no meio pode ter chegado, e
 * tentá-lo de novo na rodada seguinte duplicaria o aviso.
 */
const NO_START_RATIO = 0.1;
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

  /**
   * O que o `notify(events)` vai entregar: cada evento que passa nos filtros, com todos os
   * canais. É para guardar antes do envio, que pode ser interrompido por um reinício.
   */
  public deliveriesFor(events: readonly NotificationEventDTO[]): PendingDelivery[] {
    const channels = this.config.channels.map((channel) => channel.name);
    if (channels.length === 0) return [];
    return events.filter((e) => this.accepts(e)).map((event) => ({ event, channels }));
  }

  /**
   * Entrega os eventos a todos os canais e, dentro do mesmo teto de tempo, o que ficou
   * pendente de uma rodada anterior só aos canais que falharam. `onDelivered` é chamada a
   * cada mensagem que um canal recebe, com os mesmos objetos de evento que entraram.
   */
  public async notify(
    events: readonly NotificationEventDTO[],
    pending: readonly PendingDelivery[] = [],
    onDelivered: (channel: string, events: readonly NotificationEventDTO[]) => void = () => {}
  ): Promise<NotifyResult> {
    const { channels } = this.config;
    if (channels.length === 0 || (events.length === 0 && pending.length === 0)) {
      return { sent: 0, failed: 0 };
    }

    const selected = events.filter((e) => this.accepts(e));

    const maxTotalMs = this.config.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS;
    const deadline = Date.now() + maxTotalMs;
    const lastStart = deadline - maxTotalMs * NO_START_RATIO;
    let sent = 0;
    let failed = 0;
    const failures = new Map<string, DeliveryFailure>();
    const undelivered = new Map<NotificationEventDTO, string[]>();
    const recordFailure = (
      channel: Channel,
      err: unknown,
      lost: readonly NotificationEventDTO[]
    ): void => {
      failed += lost.length;
      const { message: reason, status, permanent } = toDeliveryError(err, 'falha no envio');
      for (const event of permanent ? [] : lost) {
        undelivered.set(event, [...(undelivered.get(event) ?? []), channel.name]);
      }
      const key = `${channel.name} ${reason}`;
      failures.set(key, {
        channel: channel.name,
        reason,
        ...(status === undefined ? {} : { status }),
        events: (failures.get(key)?.events ?? 0) + lost.length,
      });
    };

    const drain = async (channel: Channel): Promise<void> => {
      // O atrasado vai antes, por ser mais antigo, e em mensagens próprias: se for ele que o
      // canal recusa, o aviso novo não cai junto.
      const late = pending
        .filter((p) => p.channels.includes(channel.name) && this.accepts(p.event))
        .map((p) => p.event);
      const queue = [...messagesOf(channel, late), ...messagesOf(channel, selected)].values();
      const worker = async (): Promise<void> => {
        for (const message of queue) {
          try {
            if (Date.now() >= lastStart) throw new DeliveryError('tempo esgotado');
            await untilDeadline(message, deadline);
          } catch (err) {
            recordFailure(channel, err, message.events);
            continue;
          }
          sent += message.events.length;
          onDelivered(channel.name, message.events);
        }
      };
      const workers = channel.messages ? 1 : SINGLE_EVENT_CONCURRENCY;
      await Promise.all(Array.from({ length: workers }, worker));
    };

    await Promise.all(channels.map(drain));
    return {
      sent,
      failed,
      ...(failed > 0 ? { failures: [...failures.values()] } : {}),
      ...(undelivered.size > 0
        ? { undelivered: [...undelivered].map(([event, names]) => ({ event, channels: names })) }
        : {}),
    };
  }

  /**
   * O evento passa nos filtros da configuração? O de UF e o de documento só valem para o
   * evento que tem os dois, o de um serviço: a coleta parada, o resumo diário, uma Nota
   * Técnica e a NFS-e Nacional interessam a quem é de qualquer UF. A parada do SVRS não é
   * de uma UF, mas é de documentos: passa se um deles estiver no filtro.
   */
  private accepts(event: NotificationEventDTO): boolean {
    const { type, uf, document } = event;
    const { eventFilter, ufFilter, documentFilter } = this.config;
    if (eventFilter && !eventFilter.has(type)) return false;
    const documents = maintenanceDocuments(event);
    if (documents) return !documentFilter || documents.some((d) => documentFilter.has(d));
    if (!uf || !document) return true;
    return (ufFilter?.has(uf) ?? true) && (documentFilter?.has(document) ?? true);
  }
}

/** Os documentos de uma parada do SVRS; `null` em outro evento ou sem a lista. */
function maintenanceDocuments({ type, payload }: NotificationEventDTO): string[] | null {
  if (type !== 'MAINTENANCE_ANNOUNCED' && type !== 'MAINTENANCE_CHANGED') return null;
  const documents = payload?.documents;
  if (!Array.isArray(documents)) return null;
  const list = documents.filter((d): d is string => typeof d === 'string');
  return list.length > 0 ? list : null;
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
