import { describe, it, expect } from 'vitest';
import { govBrMonthUrl, parseGovBrListing } from '../src/govBrListing.js';
import { NEWS_SOURCES, sourceCandidates } from '../src/newsSources.js';

const BASE = 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias';

// Trecho real da listagem de dezembro/2026 da Receita (dois itens, enxugado).
const LISTING = `<ul>
  <li>
    <div class="conteudo">
      <div class="subtitulo-noticia">Arrecadação e Cobrança</div>
      <h2 class="titulo">
        <a href="${BASE}/2026/dezembro/receita-federal-e-comite-gestor-ampliam-prazo-para-pagar-cbs-e-ibs-de-janeiro-a-outubro-de-2027">Receita Federal e Comitê Gestor ampliam prazo para pagar CBS e IBS de janeiro a outubro de 2027</a>
      </h2>
      <div class="imagem mobile"><img class="newsImage" src="x.png" alt="Receita Federal e Comitê Gestor" /></div>
      <span class="descricao">
        <span class="data">
          16/12/2026
        </span>
        <span> - </span>
        Regime transitório dá mais tempo para quitar o saldo definitivo dos novos tributos.
      </span>
      <div class="subject-noticia"><span>Tags:</span><a href="#" class="link-category">RTC</a></div>
    </div>
  </li>
  <li>
    <div class="conteudo">
      <h2 class="titulo">
        <a href="${BASE}/2026/dezembro/alfandega-apreende-axolote">Alfândega da Receita Federal em Manaus apreende axolote vivo &amp; amostras</a>
      </h2>
      <span class="descricao">
        <span class="data">15/12/2026</span>
        <span> - </span>
        Animal estava sem documentação.
      </span>
    </div>
  </li>
</ul>`;

describe('parseGovBrListing', () => {
  it('lê título, link, data e resumo de cada notícia, na ordem da página', () => {
    expect(parseGovBrListing(LISTING)).toEqual([
      {
        title:
          'Receita Federal e Comitê Gestor ampliam prazo para pagar CBS e IBS de janeiro a outubro de 2027',
        link: `${BASE}/2026/dezembro/receita-federal-e-comite-gestor-ampliam-prazo-para-pagar-cbs-e-ibs-de-janeiro-a-outubro-de-2027`,
        publishedAt: '2026-12-16',
        summary:
          'Regime transitório dá mais tempo para quitar o saldo definitivo dos novos tributos.',
      },
      {
        title: 'Alfândega da Receita Federal em Manaus apreende axolote vivo & amostras',
        link: `${BASE}/2026/dezembro/alfandega-apreende-axolote`,
        publishedAt: '2026-12-15',
        summary: 'Animal estava sem documentação.',
      },
    ]);
  });

  it('não reconhece nada numa página sem listagem (a fonte acusa a mudança de formato)', () => {
    expect(parseGovBrListing('<html><body>Fora do ar</body></html>')).toEqual([]);
  });
});

describe('govBrMonthUrl', () => {
  it('usa o mês no fuso de Brasília, sem acento', () => {
    expect(govBrMonthUrl(BASE, new Date('2026-12-21T12:00:00Z'))).toBe(`${BASE}/2026/dezembro`);
    expect(govBrMonthUrl(BASE, new Date('2027-03-10T12:00:00Z'))).toBe(`${BASE}/2027/marco`);
    // 02h UTC de 1º de janeiro ainda é 31 de dezembro em Brasília.
    expect(govBrMonthUrl(BASE, new Date('2027-01-01T02:00:00Z'))).toBe(`${BASE}/2026/dezembro`);
  });

  it('volta para o mês anterior, atravessando o ano', () => {
    expect(govBrMonthUrl(BASE, new Date('2027-01-05T12:00:00Z'), 1)).toBe(`${BASE}/2026/dezembro`);
  });
});

describe('fonte receita-noticias', () => {
  it('lê a listagem do mês e do anterior, e deixa só o que trata de DF-e e da reforma', () => {
    const current = NEWS_SOURCES.find((s) => s.name === 'receita-noticias')!;
    const previous = NEWS_SOURCES.find((s) => s.name === 'receita-noticias-mes-anterior')!;
    expect(current.url).toMatch(/\/receitafederal\/pt-br\/assuntos\/noticias\/\d{4}\/[a-z]+$/);
    expect(previous.url).not.toBe(current.url);
    expect(sourceCandidates(current, LISTING)).toEqual([
      expect.objectContaining({
        title:
          'Receita Federal e Comitê Gestor ampliam prazo para pagar CBS e IBS de janeiro a outubro de 2027',
        source: 'Receita Federal',
        category: 'news',
        publishedAt: '2026-12-16',
      }),
    ]);
  });
});

describe('mês da Receita ainda sem notícia', () => {
  // No começo do mês, antes da primeira notícia, o endereço do mês dá a página de
  // "não encontrado" do gov.br, sem nenhum item da listagem.
  const NOT_FOUND = '<html><head><title>Página não encontrada</title></head><body></body></html>';

  it('a fonte do mês corrente fica vazia, sem contar como falha', () => {
    const current = NEWS_SOURCES.find((s) => s.name === 'receita-noticias')!;
    expect(sourceCandidates(current, NOT_FOUND)).toEqual([]);
  });

  it('a do mês anterior continua acusando a página sem publicação', () => {
    const previous = NEWS_SOURCES.find((s) => s.name === 'receita-noticias-mes-anterior')!;
    expect(() => sourceCandidates(previous, NOT_FOUND)).toThrow('nenhuma publicação reconhecida');
  });

  it('o filtro de segurança do site continua sendo erro', () => {
    const current = NEWS_SOURCES.find((s) => s.name === 'receita-noticias')!;
    const rejected = '<html><title>Request Rejected</title></html>';
    expect(() => sourceCandidates(current, rejected)).toThrow('Request Rejected');
  });
});

describe('página malformada', () => {
  it('não trava a leitura', () => {
    const page = `<h2 class="titulo">${'<a href="x'.repeat(100_000)}${'<'.repeat(1_000_000)}`;
    const started = performance.now();
    expect(parseGovBrListing(page)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
