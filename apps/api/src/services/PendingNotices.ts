import type { EnvironmentValue, NotificationEventDTO } from '@monitor-sefaz/contracts';
import type { PendingDelivery } from '@monitor-sefaz/notifier';
import type { PendingNoticesStore } from '../store/PendingNoticesStore.js';

/**
 * Os avisos que ainda não chegaram a todos os canais, por ambiente. Vale o que está na
 * memória, para os avisos saírem também com o Redis fora; o Redis guarda uma cópia, lida uma
 * vez, para continuar depois de um reinício.
 */
export class PendingNotices {
  private readonly pending = new Map<EnvironmentValue, readonly PendingDelivery[]>();
  private readonly restored = new Set<EnvironmentValue>();
  /** Para avisar uma vez por queda do Redis, e não a cada aviso entregue. */
  private failing = false;

  constructor(
    private readonly logError: (message: string) => void,
    private readonly store?: PendingNoticesStore
  ) {}

  /** Lê o que ficou de antes do reinício. Com o Redis fora, tenta de novo na rodada seguinte. */
  public async restore(env: EnvironmentValue): Promise<void> {
    if (!this.store || this.restored.has(env)) return;
    const store = this.store;
    await this.attempt(async () => {
      this.pending.set(env, [...(await store.load(env)), ...this.get(env)]);
      this.restored.add(env);
    });
  }

  public get(env: EnvironmentValue): readonly PendingDelivery[] {
    return this.pending.get(env) ?? [];
  }

  public async replace(env: EnvironmentValue, pending: readonly PendingDelivery[]): Promise<void> {
    this.pending.set(env, pending);
    // O que ainda não foi lido do Redis não pode ser apagado por cima.
    if (!this.store || !this.restored.has(env)) return;
    const store = this.store;
    await this.attempt(() => store.save(env, pending));
  }

  /** Guarda mais avisos, junto dos que já esperam. */
  public add(env: EnvironmentValue, pending: readonly PendingDelivery[]): Promise<void> {
    return this.replace(env, [...this.get(env), ...pending]);
  }

  /** Tira o que um canal acabou de receber, para um reinício agora não o repetir nele. */
  public async delivered(
    env: EnvironmentValue,
    channel: string,
    events: readonly NotificationEventDTO[]
  ): Promise<void> {
    const left = this.get(env).flatMap(({ event, channels }) => {
      const missing = events.includes(event) ? channels.filter((c) => c !== channel) : channels;
      return missing.length > 0 ? [{ event, channels: missing }] : [];
    });
    await this.replace(env, left);
  }

  private async attempt(command: () => Promise<void>): Promise<void> {
    try {
      await command();
      this.failing = false;
    } catch (err) {
      if (!this.failing) {
        this.logError(
          'Avisos pendentes só na memória, um reinício agora os perde: ' +
            (err instanceof Error ? err.message : String(err))
        );
      }
      this.failing = true;
    }
  }
}
