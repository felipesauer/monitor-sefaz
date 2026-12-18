import type { SefaPrFetcher } from './SefaPrProvider.js';

/** A API recusou por excesso de requisições e disse quando volta a aceitar. */
export class SefaPrRateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super('a SEFA-PR recusou por limite de requisições (HTTP 429)');
    this.name = 'SefaPrRateLimitError';
  }
}

/** O que o disjuntor lembra entre uma rodada e outra. */
export interface SefaPrBreakerState {
  /** Falhas seguidas, sem nenhuma resposta boa no meio. */
  readonly failures: number;
  /** Até quando (ms) nenhuma chamada sai; `0` com o disjuntor fechado. */
  readonly openUntil: number;
}

export interface SefaPrBreakerStore {
  load(): SefaPrBreakerState;
  save(state: SefaPrBreakerState): void;
}

const CLOSED: SefaPrBreakerState = { failures: 0, openUntil: 0 };

/** Falhas seguidas que abrem o disjuntor: duas rodadas, com dois documentos cada. */
export const SEFAPR_MAX_FAILURES = 4;

/** Quanto tempo a API descansa depois disso. */
export const SEFAPR_OPEN_MS = 30 * 60_000;

/** Guarda o estado na memória, para quem fica de pé entre as rodadas (a API). */
export function memoryBreakerStore(): SefaPrBreakerStore {
  let state = CLOSED;
  return {
    load: () => state,
    save: (next) => {
      state = next;
    },
  };
}

/**
 * Para de chamar a API da SEFA-PR quando ela está fora ou pede para esperar. A
 * API é de terceiro e de graça: num 429, nada sai até o prazo que ela deu; depois
 * de `SEFAPR_MAX_FAILURES` falhas seguidas, nada sai por `SEFAPR_OPEN_MS`.
 * Passado o prazo, uma nova falha abre de novo na hora e uma resposta boa zera.
 */
export function withSefaPrBreaker(
  fetcher: SefaPrFetcher,
  store: SefaPrBreakerStore = memoryBreakerStore(),
  now: () => number = () => Date.now()
): SefaPrFetcher {
  return async (url) => {
    const { openUntil } = store.load();
    if (openUntil > now()) {
      throw new Error(`SEFA-PR em pausa até ${new Date(openUntil).toISOString()}`);
    }
    try {
      const body = await fetcher(url);
      // A outra chamada da rodada pode ter recebido um 429: a pausa dela vale.
      if (store.load().openUntil <= now()) store.save(CLOSED);
      return body;
    } catch (err) {
      const current = store.load();
      const failures = current.failures + 1;
      const pause =
        err instanceof SefaPrRateLimitError
          ? err.retryAfterMs
          : failures >= SEFAPR_MAX_FAILURES
            ? SEFAPR_OPEN_MS
            : 0;
      store.save({
        failures,
        openUntil: pause > 0 ? Math.max(current.openUntil, now() + pause) : current.openUntil,
      });
      throw err;
    }
  };
}
