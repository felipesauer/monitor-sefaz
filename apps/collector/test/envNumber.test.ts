import { describe, expect, it } from 'vitest';
import { envNumber } from '../src/envNumber.js';

function read(value: string | undefined) {
  const log: string[] = [];
  const result = envNumber('HISTORY_RETENTION_MS', 1000, { HISTORY_RETENTION_MS: value }, (m) =>
    log.push(m)
  );
  return { result, log };
}

describe('envNumber', () => {
  it.each([
    ['5000', 5000],
    [' 0.75 ', 0.75],
  ])('usa o valor válido "%s"', (value, expected) => {
    expect(read(value)).toEqual({ result: expected, log: [] });
  });

  it.each([undefined, '', '  '])('sem valor (%j), usa o padrão sem avisar', (value) => {
    expect(read(value)).toEqual({ result: 1000, log: [] });
  });

  it.each(['7d', 'NaN', 'Infinity', '0', '-1'])('com "%s", avisa e usa o padrão', (value) => {
    expect(read(value)).toEqual({
      result: 1000,
      log: [`HISTORY_RETENTION_MS="${value}" não é um número positivo; usando o padrão, 1000.`],
    });
  });
});
