import type { EnvironmentValue } from '@monitor-sefaz/contracts';
import type { StatusStore } from '../store/StatusStore.js';

/** Ainda não há rodada gravada. Responde 503, como o Worker sem rodada no KV. */
export class NoRoundError extends Error {
  public readonly statusCode = 503;

  constructor(env: EnvironmentValue) {
    super(`Ainda não há rodada gravada de ${env}`);
    this.name = 'NoRoundError';
  }
}

/** Hora (ms) da última rodada gravada do ambiente, ou `NoRoundError`. */
export async function lastRound(store: StatusStore, env: EnvironmentValue): Promise<number> {
  const at = await store.getLastRoundAt(env);
  if (at === null) {
    throw new NoRoundError(env);
  }
  return at;
}
