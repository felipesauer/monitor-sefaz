import type { Redis } from 'ioredis';
import { z } from 'zod';
import { notificationEventSchema, type EnvironmentValue } from '@monitor-sefaz/contracts';
import { PENDING_MAX_AGE_MS, type PendingDelivery } from '@monitor-sefaz/notifier';

/** Guarda, por ambiente, os avisos que ainda não chegaram a todos os canais. */
export interface PendingNoticesStore {
  load(env: EnvironmentValue): Promise<readonly PendingDelivery[]>;
  /** Troca a lista inteira; vazia, não sobra nada guardado. */
  save(env: EnvironmentValue, pending: readonly PendingDelivery[]): Promise<void>;
}

const pendingSchema = z.array(
  z.object({ event: notificationEventSchema, channels: z.array(z.string()) })
);

/**
 * No Redis, para um reinício no meio do envio não perder o aviso. Vão só o evento e os nomes
 * dos canais, nunca a URL nem o token. A chave expira com o prazo do reenvio: depois dele,
 * nenhum destes avisos sairia.
 */
export class RedisPendingNoticesStore implements PendingNoticesStore {
  constructor(private readonly redis: Redis) {}

  private key(env: EnvironmentValue): string {
    return `notify:pending:${env}`;
  }

  /** O que não é uma lista de avisos (outra versão, texto truncado) conta como nada pendente. */
  public async load(env: EnvironmentValue): Promise<readonly PendingDelivery[]> {
    const raw = await this.redis.get(this.key(env));
    if (raw === null) return [];
    try {
      return pendingSchema.parse(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  public async save(env: EnvironmentValue, pending: readonly PendingDelivery[]): Promise<void> {
    if (pending.length === 0) {
      await this.redis.del(this.key(env));
      return;
    }
    await this.redis.set(this.key(env), JSON.stringify(pending), 'PX', PENDING_MAX_AGE_MS);
  }
}
