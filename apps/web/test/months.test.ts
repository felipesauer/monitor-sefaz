import { describe, expect, it } from 'vitest';
import { MONTH_ABBREVIATIONS, MONTH_NAMES } from '../src/lib/months.js';

describe('nomes dos meses', () => {
  it('são os do calendário em português, em ordem', () => {
    const fmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });
    const calendar = Array.from({ length: 12 }, (_, m) => fmt.format(Date.UTC(2026, m, 1)));
    expect(MONTH_NAMES).toEqual(calendar);
  });

  it('abrevia com três letras', () => {
    expect(MONTH_ABBREVIATIONS.join(' ')).toBe('jan fev mar abr mai jun jul ago set out nov dez');
  });
});
