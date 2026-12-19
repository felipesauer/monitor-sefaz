import { describe, expect, it } from 'vitest';
import { CSTAT_DOWN, CSTAT_OPERATIONAL, CSTAT_SLOWDOWN } from '@monitor-sefaz/catalog';
import { stateToCStat } from '../../src/domain/cstat.js';
import { ServiceState } from '../../src/domain/types.js';

describe('stateToCStat', () => {
  it('dá 107 para operando, inclusive em contingência', () => {
    expect(stateToCStat(ServiceState.Operational)).toBe(CSTAT_OPERATIONAL);
    expect(stateToCStat(ServiceState.Contingency)).toBe(CSTAT_OPERATIONAL);
  });

  it('dá 108 para lentidão e 109 para fora do ar', () => {
    expect(stateToCStat(ServiceState.SlowDown)).toBe(CSTAT_SLOWDOWN);
    expect(stateToCStat(ServiceState.Down)).toBe(CSTAT_DOWN);
  });

  it('não dá código para sem leitura', () => {
    expect(stateToCStat(ServiceState.Error)).toBeNull();
  });
});
