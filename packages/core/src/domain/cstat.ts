import { CSTAT_DOWN, CSTAT_OPERATIONAL, CSTAT_SLOWDOWN } from '@monitor-sefaz/catalog';
import { ServiceState } from './types.js';

/**
 * O `cStat` da SEFAZ que corresponde ao estado, para as fontes que só publicam o
 * estado. Contingência conta como operando (107). Sem leitura não tem código.
 */
export function stateToCStat(state: ServiceState): number | null {
  switch (state) {
    case ServiceState.Operational:
    case ServiceState.Contingency:
      return CSTAT_OPERATIONAL;
    case ServiceState.SlowDown:
      return CSTAT_SLOWDOWN;
    case ServiceState.Down:
      return CSTAT_DOWN;
    default:
      return null;
  }
}
