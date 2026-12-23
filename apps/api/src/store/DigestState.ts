import type { Redis } from 'ioredis';

/** Guarda o dia (UTC, `AAAA-MM-DD`) do último resumo diário entregue. */
export interface DigestState {
  getLastDate(): Promise<string | null>;
  setLastDate(date: string): Promise<void>;
}

/** No Redis, para um reinício não repetir o resumo do dia. */
export class RedisDigestState implements DigestState {
  private static readonly KEY = 'digest:last-date';

  constructor(private readonly redis: Redis) {}

  public getLastDate(): Promise<string | null> {
    return this.redis.get(RedisDigestState.KEY);
  }

  public async setLastDate(date: string): Promise<void> {
    await this.redis.set(RedisDigestState.KEY, date);
  }
}
