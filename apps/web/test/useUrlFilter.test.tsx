import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUrlFilter, useUrlText } from '../src/hooks/useUrlFilter.js';

const at = (url: string) => window.history.replaceState({ scrollY: 7 }, '', url);
const OPTIONS = ['MT', 'SP'] as const;
const filter = () => renderHook(() => useUrlFilter<string>('uf', 'ALL', OPTIONS)).result;

describe('useUrlFilter: o filtro no endereço', () => {
  beforeEach(() => at('/ocorrencias/'));
  afterEach(() => at('/'));

  it('abre com o valor do endereço, em maiúsculas ou minúsculas', () => {
    at('/ocorrencias/?uf=mt');
    expect(filter().current[0]).toBe('MT');
  });

  it('ignora um valor que não existe', () => {
    at('/ocorrencias/?uf=ZZ');
    expect(filter().current[0]).toBe('ALL');
  });

  it('grava a escolha sem entrada nova no histórico e sem mexer no resto do endereço', () => {
    at('/ocorrencias/?documento=NFe#topo');
    const entries = window.history.length;
    const result = filter();
    act(() => result.current[1]('SP'));
    expect(result.current[0]).toBe('SP');
    expect(window.location.search).toBe('?documento=NFe&uf=SP');
    expect(window.location.hash).toBe('#topo');
    expect(window.history.length).toBe(entries);
    expect(window.history.state).toEqual({ scrollY: 7 });
  });

  it('a escolha padrão tira o parâmetro', () => {
    at('/ocorrencias/?uf=MT');
    const result = filter();
    act(() => result.current[1]('ALL'));
    expect(window.location.search).toBe('');
  });

  it('com o navegador recusando a troca, o filtro vale do mesmo jeito', () => {
    const refuse = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('100 trocas em 30 segundos', 'SecurityError');
    });
    const result = filter();
    act(() => result.current[1]('MT'));
    expect(result.current[0]).toBe('MT');
    refuse.mockRestore();
  });

  it('o texto livre também vai e volta pelo endereço', () => {
    at('/nfse-nacional/?municipio=S%C3%A3o%20Paulo');
    const { result } = renderHook(() => useUrlText('municipio'));
    expect(result.current[0]).toBe('São Paulo');
    act(() => result.current[1]('  '));
    expect(window.location.search).toBe('');
  });
});
