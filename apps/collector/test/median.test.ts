import { describe, expect, it } from 'vitest';
import { median, medianMs } from '../src/median.js';

describe('median', () => {
  it('com um número ímpar de valores, devolve o do meio', () => {
    expect(median([300, 100, 200])).toBe(200);
    expect(median([7])).toBe(7);
  });

  it('com um número par de valores, devolve a média dos dois do meio', () => {
    expect(median([400, 100, 200, 301])).toBe(250.5);
    expect(median([60, 80])).toBe(70);
  });

  it('ordena por valor, e não como texto', () => {
    expect(median([1000, 90, 200])).toBe(200);
  });

  it('sem valores, devolve null', () => {
    expect(median([])).toBeNull();
  });

  it('não muda a lista recebida', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('medianMs', () => {
  it('arredonda para ms inteiros e mantém o null da lista vazia', () => {
    expect(medianMs([100, 201])).toBe(151);
    expect(medianMs([100, 200, 300])).toBe(200);
    expect(medianMs([])).toBeNull();
  });
});
