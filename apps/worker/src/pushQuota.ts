import { DurableObject } from 'cloudflare:workers';

/**
 * Orçamento diário de gravações dos avisos no navegador.
 *
 * O KV do plano grátis tem 1.000 gravações e 1.000 exclusões por dia, e a coleta
 * usa cerca de 290 gravações. Aqui se conta quanto o cadastro já gastou hoje,
 * num Durable Object só: ele atende um pedido por vez, então a conta é exata, e
 * grava no armazenamento dele, que não sai da cota do KV. O que não serviu:
 *
 * - contador no próprio KV: uma gravação a mais por cadastro, e pedidos ao mesmo
 *   tempo em cidades diferentes leriam o mesmo número;
 * - listar o KV: 1.000 listagens por dia, as mesmas que a entrega dos avisos usa;
 * - `[[ratelimits]]`: só conta 10 ou 60 segundos, e por datacenter;
 * - Cache API: por datacenter, e sem efeito em workers.dev.
 */

/** `new`: assinatura nova. `change`: outra lista de UFs ou prazo renovado. `remove`: desligar. */
export type PushWriteKind = 'new' | 'change' | 'remove';

interface DailyLimit {
  readonly total: number;
  /** Parte de cada faixa de clientes: um endereço só não gasta o total do dia. */
  readonly perBucket: number;
}

/**
 * `new` + `change` somam 500 gravações: com as ~290 da coleta sobram ~200. O
 * `remove` sai da cota de exclusões, dividida com a limpeza feita pela entrega.
 */
export const PUSH_DAILY_LIMITS: Readonly<Record<PushWriteKind, DailyLimit>> = {
  new: { total: 300, perBucket: 20 },
  change: { total: 200, perBucket: 30 },
  remove: { total: 800, perBucket: 40 },
};

/**
 * Os clientes caem em faixas pelo hash do endereço (`clientBucket` em push.ts). O
 * que fica guardado é só o número da faixa, dividida por milhões de endereços:
 * dá para limitar por dia sem guardar o IP de ninguém.
 */
export const PUSH_CLIENT_BUCKETS = 1024;

interface DayUsage {
  /** Dia em UTC, quando a cota do KV também zera. */
  readonly day: string;
  /** Gastos por tipo (`new`) e por tipo e faixa (`new:513`). */
  readonly counts: Record<string, number>;
}

const STORAGE_KEY = 'usage';

export class PushQuota extends DurableObject {
  /** Reserva uma gravação. `false` quando o dia, ou a faixa do cliente, já gastou a parte dela. */
  public async take(kind: PushWriteKind, bucket: number, now = Date.now()): Promise<boolean> {
    const day = new Date(now).toISOString().slice(0, 10);
    const stored = await this.ctx.storage.get<DayUsage>(STORAGE_KEY);
    const counts = stored?.day === day ? stored.counts : {};
    const slot = `${kind}:${bucket}`;
    const total = counts[kind] ?? 0;
    const mine = counts[slot] ?? 0;
    const limit = PUSH_DAILY_LIMITS[kind];
    if (total >= limit.total || mine >= limit.perBucket) return false;
    await this.ctx.storage.put<DayUsage>(STORAGE_KEY, {
      day,
      counts: { ...counts, [kind]: total + 1, [slot]: mine + 1 },
    });
    return true;
  }
}
