import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { matchUf, searchUfs, UfSearch } from '../src/components/UfSearch.js';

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

describe('searchUfs', () => {
  it('aceita parte do nome e devolve todos os que casam', () => {
    expect(searchUfs('mato')).toEqual(['MT', 'MS']);
    expect(searchUfs('rio')).toEqual(['RJ', 'RN', 'RS']);
    expect(searchUfs('sergi')).toEqual(['SE']);
  });

  it('com o nome ou a sigla certos, devolve só aquele estado', () => {
    // "Pará" também é o começo de "Paraíba" e "Paraná".
    expect(searchUfs('Pará')).toEqual(['PA']);
    expect(searchUfs('Mato Grosso')).toEqual(['MT']);
    expect(searchUfs('')).toEqual([]);
  });
});

describe('UfSearch', () => {
  const search = (text: string) => {
    render(<UfSearch />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: text } });
    fireEvent.submit(screen.getByRole('search'));
    return input;
  };

  it('com mais de um estado possível, lista os que casam com o link de cada um', () => {
    search('mato');
    expect(screen.getByRole('link', { name: 'Mato Grosso (MT)' })).toHaveAttribute(
      'href',
      '/sefaz-mt/'
    );
    expect(screen.getByRole('link', { name: 'Mato Grosso do Sul (MS)' })).toBeInTheDocument();
  });

  it('sem nenhum, mostra o aviso na tela e tira quando o texto muda', () => {
    const input = search('xyz');
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum estado com esse nome.');
    expect(screen.getByRole('status')).not.toHaveClass('sr-only');
    fireEvent.change(input, { target: { value: 'x' } });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
