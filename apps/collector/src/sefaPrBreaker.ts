import { readFileSync, writeFileSync } from 'node:fs';
import type { SefaPrBreakerState, SefaPrBreakerStore } from '@monitor-sefaz/core';

/**
 * O estado do disjuntor da SEFA-PR num arquivo da pasta de dados: cada coleta é um
 * processo novo, e a pasta viaja entre elas pelo cache do Actions. Arquivo
 * ausente ou inválido é disjuntor fechado.
 */
export function fileBreakerStore(path: string): SefaPrBreakerStore {
  return {
    load(): SefaPrBreakerState {
      try {
        const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<SefaPrBreakerState> | null;
        if (Number.isFinite(raw?.failures) && Number.isFinite(raw?.openUntil)) {
          return { failures: raw!.failures!, openUntil: raw!.openUntil! };
        }
      } catch {
        // Ausente ou ilegível: fechado.
      }
      return { failures: 0, openUntil: 0 };
    },
    save: (state) => writeFileSync(path, JSON.stringify(state)),
  };
}
