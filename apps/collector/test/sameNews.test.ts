import { describe, expect, it } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { NewsFileDTO } from '@monitor-sefaz/contracts';
import { reconcileNews, type NewsCandidate } from '../src/news.js';
import { isSameTitle } from '../src/sameNews.js';

const AT = '2026-12-19T12:00:00.000Z';
const LATER = '2026-12-19T13:00:00.000Z';
const EMPTY: NewsFileDTO = { updatedAt: new Date(0).toISOString(), items: [] };
const RECEITA = 'Receita Federal';
const FAZENDA = 'Ministério da Fazenda';
const CGIBS = 'Comitê Gestor do IBS';

const news = (source: string, title: string, over: Partial<NewsCandidate> = {}): NewsCandidate => ({
  title,
  source,
  link: `https://${encodeURIComponent(source)}.example/${encodeURIComponent(title)}`,
  category: 'news',
  publishedAt: '2026-12-18',
  ...over,
});

const PRAZO =
  'Prazo para cancelamento das opções pelo Simples Nacional e pelo regime regular do IBS e da CBS termina';

// Os pares da issue #304.
const SAME: [string, string][] = [
  [`${PRAZO} em 20 de dezembro`, `${PRAZO} no domingo (20/12)`],
  [
    'Receita Federal divulga documentação da nova API do PGDAS-D',
    'Receita Federal divulga documentação da nova API do Programa Gerador do Documento de Arrecadação do Simples Nacional',
  ],
  [
    'Receita Federal, CGIBS e CFC vão orientar mais de 25 mil profissionais sobre destaque de CBS/IBS',
    'RFB, CGIBS e CFC vão orientar mais de 25 mil profissionais sobre destaques da CBS/IBS nos DF-e',
  ],
];

const DIFFERENT: [string, string][] = [
  [
    'Receita Federal e CGIBS publicam o Ato Técnico Conjunto 12/2026 sobre o leiaute da NF-e',
    'Receita Federal e CGIBS publicam o Ato Técnico Conjunto 13/2026 sobre o leiaute da NF-e',
  ],
  [
    'Destaque de CBS e IBS será obrigatório na NF-e em janeiro',
    'Destaque de CBS e IBS não será obrigatório na NF-e em janeiro',
  ],
  [
    'Receita Federal divulga documentação da nova API do PGDAS-D',
    'Receita Federal divulga calendário da reforma tributária do consumo',
  ],
];

describe('isSameTitle', () => {
  it.each(SAME)('é a mesma notícia: %s', (a, b) => {
    expect(isSameTitle(a, b)).toBe(true);
    expect(isSameTitle(b, a)).toBe(true);
  });

  it.each(DIFFERENT)('são notícias diferentes: %s', (a, b) => {
    expect(isSameTitle(a, b)).toBe(false);
  });
});

describe('reconcileNews com a mesma notícia em mais de um órgão', () => {
  const titles = (candidates: NewsCandidate[]) =>
    reconcileNews(EMPTY, candidates, AT).items.map((i) => i.title);

  it('cada par da issue vira uma publicação, a da fonte mais específica', () => {
    const [prazo, api, cfc] = SAME as [[string, string], [string, string], [string, string]];
    const { items } = reconcileNews(
      EMPTY,
      [
        news(FAZENDA, prazo[1]),
        news(RECEITA, prazo[0]),
        news(RECEITA, api[0]),
        news(FAZENDA, api[1], { publishedAt: '2026-12-19' }),
        news(RECEITA, cfc[0]),
        news(CGIBS, cfc[1]),
      ],
      AT
    );
    expect(items.map((i) => [i.source, i.title]).sort()).toEqual(
      [
        [RECEITA, prazo[0]],
        [RECEITA, api[0]],
        [CGIBS, cfc[1]],
      ].sort()
    );
  });

  it('junta também as que já estavam repetidas no feed, e guarda quando a notícia apareceu', () => {
    const [receita, fazenda] = SAME[0]!;
    const first = reconcileNews(EMPTY, [news(FAZENDA, fazenda)], AT);
    const second = reconcileNews(first, [news(RECEITA, receita)], LATER);
    expect(second.items).toMatchObject([{ source: RECEITA, firstSeenAt: AT }]);
    // A leitura seguinte traz as duas de novo e não muda nada.
    const third = reconcileNews(second, [news(FAZENDA, fazenda), news(RECEITA, receita)], LATER);
    expect(third.items).toEqual(second.items);
  });

  it('não junta as distantes no tempo, as sem data nem as da mesma fonte', () => {
    const [a, b] = SAME[0]!;
    expect(
      titles([news(RECEITA, a), news(FAZENDA, b, { publishedAt: '2026-12-15' })])
    ).toHaveLength(2);
    expect(titles([news(RECEITA, a), news(FAZENDA, b, { publishedAt: null })])).toHaveLength(2);
    expect(titles([news(RECEITA, a), news(RECEITA, b)])).toHaveLength(2);
  });

  it('não mexe em Nota Técnica nem em ato com título parecido', () => {
    const title = 'Nota Técnica 2026.004 v1.02 - Publicada em 02/12/2026';
    expect(
      titles([
        news('Portal da NF-e', title, {
          category: 'technical-note',
          documents: [DocumentType.NF3e],
        }),
        news('Portal DF-e do SVRS', title, {
          category: 'technical-note',
          documents: [DocumentType.NFCom],
        }),
        news('Receita Federal e CGIBS', SAME[0]![0], { category: 'legislation' }),
        news(FAZENDA, SAME[0]![1]),
      ])
    ).toHaveLength(4);
  });
});
