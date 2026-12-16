import { describe, it, expect } from 'vitest';
import { matchUf } from '../src/components/UfSearch.js';

describe('matchUf', () => {
  it('acha o estado pelo nome, pela sigla ou pela opção da lista', () => {
    expect(matchUf('Mato Grosso')).toBe('MT');
    expect(matchUf('mt')).toBe('MT');
    expect(matchUf('SEFAZ-SP')).toBe('SP');
    expect(matchUf('Sao Paulo')).toBe('SP');
    expect(matchUf('Paraná (PR)')).toBe('PR');
  });

  it('não chuta quando o texto não é um estado', () => {
    expect(matchUf('')).toBeNull();
    expect(matchUf('Mato')).toBeNull();
  });
});
