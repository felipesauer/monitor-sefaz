import { AVAILABILITY_URLS } from '@monitor-sefaz/core';
import { describe, expect, it } from 'vitest';
import { receitaAges } from '../src/receitaAge.js';

describe('receitaAges', () => {
  const [nfe] = AVAILABILITY_URLS.NFe!;
  const [cte] = AVAILABILITY_URLS.CTe!;
  const now = Date.parse('2026-12-23T11:10:00-03:00');

  it('diz há quanto tempo cada página foi verificada, uma vez por endereço', () => {
    const pages = new Map([
      [nfe!, 'Última Verificação: 23/12/2026 11:09:30'],
      [cte!, 'sem data'],
    ]);
    expect(receitaAges(pages, now)).toEqual([
      'Página da Receita (www.nfe.fazenda.gov.br): verificada há 30 s.',
      'Página da Receita (www.cte.fazenda.gov.br): sem a data da verificação.',
    ]);
  });

  it('acusa a página que não foi lida', () => {
    expect(receitaAges(new Map(), now)).toHaveLength(2);
    expect(receitaAges(new Map(), now)[0]).toContain('sem leitura');
  });
});
