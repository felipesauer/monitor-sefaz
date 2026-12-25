import { describe, it, expect } from 'vitest';
import { isUp, averageLatency } from '../src/availability.js';

describe('isUp', () => {
  it('conta OPERATIONAL e CONTINGENCY como no ar', () => {
    expect(isUp('OPERATIONAL')).toBe(true);
    expect(isUp('CONTINGENCY')).toBe(true);
  });

  it('conta SLOWDOWN, DOWN e ERROR como fora do ar', () => {
    expect(isUp('SLOWDOWN')).toBe(false);
    expect(isUp('DOWN')).toBe(false);
    expect(isUp('ERROR')).toBe(false);
  });
});

describe('averageLatency', () => {
  it('deixa de fora o 0, que é "não medido"', () => {
    expect(averageLatency([0, 0, 1000])).toBe(1000);
    expect(averageLatency([2000, 0, 2200])).toBe(2100);
  });

  it('retorna null quando ninguém foi medido', () => {
    expect(averageLatency([0, 0])).toBeNull();
  });

  it('retorna null quando não há nenhuma medição', () => {
    expect(averageLatency([])).toBeNull();
  });

  it('ignora valores negativos', () => {
    expect(averageLatency([-1, 1000, 1000])).toBe(1000);
  });

  it('arredonda para inteiro', () => {
    expect(averageLatency([100, 101])).toBe(101);
  });
});
