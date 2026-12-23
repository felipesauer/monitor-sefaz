import { describe, it, expect } from 'vitest';
import {
  NEWS_SOURCES,
  fetchNewsSources,
  newestActFirst,
  sourceCandidates,
  type NewsSource,
} from '../src/newsSources.js';
import { actDate } from '../src/actContent.js';
import { parseFeed } from '../src/newsFeed.js';
import { isAboutDfe } from '../src/news.js';
import { parseTechnicalNotes } from '@monitor-sefaz/core';

const PORTAL_LIST = `<div id="conteudoDinamico">
  <p><a href="exibirArquivo.aspx?conteudo=a1="><span class="tituloConteudo">Informe Técnico 2026.003 - Publicado em 05/12/2026</span></a></p>
  <p><a href="exibirArquivo.aspx?conteudo=a2="><span class="tituloConteudo">Informe Técnico 2026.002</span></a></p>
  <p><a href="exibirArquivo.aspx?conteudo=a3="><span class="tituloConteudo">Informe Técnico 2026.001</span></a></p>
</div>`;

const RSS = `<rss><channel>
  <item><title>Receita libera APIs da CBS</title><link>https://exemplo.gov.br/cbs</link></item>
  <item><title>Operação apreende carga</title><link>https://exemplo.gov.br/apreensao</link></item>
</channel></rss>`;

const portal: NewsSource = {
  name: 'informes',
  label: 'Portal da NF-e',
  category: 'technical-report',
  url: 'https://portal/informes',
  parse: (html) => parseTechnicalNotes(html),
  take: 2,
};

const receita: NewsSource = {
  name: 'receita',
  label: 'Receita Federal',
  category: 'news',
  url: 'https://receita/rss',
  parse: parseFeed,
  take: 30,
  relevant: (entry) => isAboutDfe({ title: entry.title }),
};

describe('sourceCandidates', () => {
  it('aproveita só o topo da lista, com link absoluto e data do título', () => {
    const items = sourceCandidates(portal, PORTAL_LIST);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      title: 'Informe Técnico 2026.003 - Publicado em 05/12/2026',
      link: 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=a1=',
      source: 'Portal da NF-e',
      category: 'technical-report',
      publishedAt: '2026-12-05',
    });
  });

  it('filtra o que não é do assunto, nas fontes generalistas', () => {
    expect(sourceCandidates(receita, RSS).map((i) => i.title)).toEqual([
      'Receita libera APIs da CBS',
    ]);
  });

  it('na lista de Ajustes fora de ordem, pega os atos mais novos', () => {
    const html = `<div>${['01/20', '04/19', '14/26', '05/18', '03/26', '21/25']
      .map((n, i) => `<a href="x${i}"><span class="tituloConteudo">Ajuste SINIEF ${n}</span></a>`)
      .join('')}</div>`;
    const ajustes: NewsSource = { ...portal, take: 3, order: newestActFirst };
    expect(sourceCandidates(ajustes, html).map((i) => i.title)).toEqual([
      'Ajuste SINIEF 14/26',
      'Ajuste SINIEF 03/26',
      'Ajuste SINIEF 21/25',
    ]);
  });

  it('página sem nenhuma publicação reconhecida é erro, não lista vazia', () => {
    expect(() => sourceCandidates(portal, '<html>manutenção</html>')).toThrow();
  });
});

describe('avisos do SVRS na página do CT-e', () => {
  it('aproveita só os que citam o BP-e, já marcados como dele', () => {
    const source = NEWS_SOURCES.find((s) => s.name === 'svrs-avisos-cte')!;
    const article = (id: number, title: string, body: string) =>
      `<article class="conteudo-lista__item"><header><time datetime="21/08/2025"></time><h2 class="conteudo-lista__item__titulo"><a id="#${id}" href="#">${title}</a></h2></header><p>${body}</p></article>`;
    const html =
      article(1, 'Manutenção no datacenter', 'No dia 31 de agosto, das 07:00 às 09:00: CTe, BPe.') +
      article(2, 'Bloqueio no CT-e', 'Parada só do CTe.');
    expect(sourceCandidates(source, html)).toMatchObject([
      {
        title: 'Manutenção no datacenter',
        link: 'https://dfe-portal.svrs.rs.gov.br/Cte/Avisos/1',
        documents: ['BPe'],
      },
    ]);
  });

  it('página reconhecida sem aviso do BP-e é lista vazia, não o erro de formato', () => {
    const source = NEWS_SOURCES.find((s) => s.name === 'svrs-avisos-cte')!;
    const html = `<article class="conteudo-lista__item"><header><time datetime="21/08/2025"></time><h2 class="conteudo-lista__item__titulo"><a id="#2" href="#">Bloqueio no CT-e</a></h2></header><p>Parada só do CTe.</p></article>`;
    expect(sourceCandidates(source, html)).toEqual([]);
  });
});

describe('actDate', () => {
  it('lê a data do título do ato', () => {
    expect(actDate('Ato Conjunto RFB/CGIBS Nº 7, de 11 de novembro DE 2026')).toBe('2026-11-11');
    expect(actDate('Ato Técnico Conjunto nº 14/2026')).toBeNull();
  });

  it('lê a data do cabeçalho do PDF, que vem com espaço antes da vírgula', () => {
    // Texto real do PDF do Ato Técnico Conjunto nº 13/2026 e do Ato Conjunto nº 12/2026.
    expect(
      actDate('ATO TÉCNICO CONJUNTO SUFIS / CGIBS Nº 13 , DE 30 DE NOVEMBRO DE 2026 Publicado(a)')
    ).toBe('2026-11-30');
    expect(actDate('ATO CONJUNTO RFB / CGIBS Nº 12 , DE 9 DE DEZEMBRO DE 2026')).toBe('2026-12-09');
  });
});

describe('fetchNewsSources', () => {
  it('uma fonte que falha não derruba as outras', async () => {
    const fetcher = async (url: string): Promise<string> => {
      if (url === receita.url) throw new Error('timeout');
      return PORTAL_LIST;
    };
    const { candidates, failures } = await fetchNewsSources(fetcher, [portal, receita]);
    expect(candidates).toHaveLength(2);
    expect(failures).toEqual([{ source: 'receita', error: 'timeout' }]);
  });
});
