import { describe, it, expect } from 'vitest';
import { cgibsNewsDate, parseCgibsNews } from '../src/cgibs.js';
import { fetchNewsSources, NEWS_SOURCES, sourceCandidates } from '../src/newsSources.js';

// Trecho real da página inicial (30/12/2026, sem as imagens; a segunda notícia é inventada).
const item = (href: string, title: string, summary: string) => `
  <div class="lista-publicacoes-modular-2__item">
    <figure class="lista-publicacoes-modular-2__item__imagem"><a href="${href}" target=_self></a></figure>
    <div class="lista-publicacoes-modular-2__item__corpo">
      <h4 class="lista-publicacoes-modular-2__item__titulo">
        <a href="${href}" target=_self>
          ${title}
        </a>
      </h4>
      <p class="lista-publicacoes-modular-2__item__descricao">
        ${summary}
      </p>
    </div>
  </div>`;
const SPLIT_PAYMENT =
  '/receita-federal-e-comite-gestor-do-ibs-anunciam-implementacao-gradual-do-split-payment-a-partir-de-2027';
const SEATING = '/conselho-superior-toma-posse';
const HOME = `<div class="wrapper__noticias"><section class="lista-publicacoes-modular-2">
  ${item(
    SPLIT_PAYMENT,
    'Receita Federal e Comit&ecirc; Gestor do IBS anunciam implementa&ccedil;&atilde;o gradual do split payment a partir de 2027',
    'Primeira etapa ser&aacute; opcional e restrita &agrave;s opera&ccedil;&otilde;es entre empresas'
  )}
  ${item(SEATING, 'Conselho Superior toma posse', 'Cerim&ocirc;nia em Bras&iacute;lia')}
</section></div>
<section class="publicacao-modular"><h2 class="publicacao-modular__titulo">Central de Conte&uacute;do</h2></section>`;
const ARTICLE = `<meta property="article:published_time" content="2026-12-30T16:01:00-0300" />
  <time datetime="2026-12-30T16:01:00-0300">30/12/2026 &agrave;s 16h01min</time>`;
const REJECTED =
  '<html><head><title>Request Rejected</title></head><body>The requested URL was rejected.</body></html>';
const SITE = 'https://www.cgibs.gov.br';
const source = NEWS_SOURCES.find((s) => s.name === 'cgibs-noticias')!;

describe('parseCgibsNews', () => {
  it('lê título, link absoluto e resumo, decodificando os acentos', () => {
    expect(parseCgibsNews(HOME)).toEqual([
      {
        title:
          'Receita Federal e Comitê Gestor do IBS anunciam implementação gradual do split payment a partir de 2027',
        link: `${SITE}${SPLIT_PAYMENT}`,
        publishedAt: null,
        summary: 'Primeira etapa será opcional e restrita às operações entre empresas',
      },
      {
        title: 'Conselho Superior toma posse',
        link: `${SITE}${SEATING}`,
        publishedAt: null,
        summary: 'Cerimônia em Brasília',
      },
    ]);
  });

  it('página sem as notícias não traz nada (a fonte acusa a mudança)', () => {
    expect(parseCgibsNews('<html>erro</html>')).toEqual([]);
    expect(() => sourceCandidates(source, '<html>erro</html>')).toThrow(/nenhuma publicação/);
  });

  it('o pedido recusado pelo site é dito como recusa', () => {
    expect(() => sourceCandidates(source, REJECTED)).toThrow(/o site recusou o pedido/);
  });

  it('a data sai da página da notícia', () => {
    expect(cgibsNewsDate(ARTICLE)).toBe('2026-12-30');
    expect(cgibsNewsDate(REJECTED)).toBeNull();
  });
});

describe('cgibs-noticias', () => {
  const read = async (pages: Record<string, string>) => {
    const asked: string[] = [];
    const result = await fetchNewsSources(
      async (url) => {
        asked.push(url);
        const body = pages[url.slice(SITE.length)];
        if (body === undefined) throw new Error('timeout');
        return body;
      },
      [source]
    );
    return { asked, ...result };
  };

  it('deixa só o que trata da reforma e abre só essas páginas para ler a data', async () => {
    const { asked, candidates, failures } = await read({
      '/inicial': HOME,
      [SPLIT_PAYMENT]: ARTICLE,
    });
    expect(failures).toEqual([]);
    expect(asked).toEqual([`${SITE}/inicial`, `${SITE}${SPLIT_PAYMENT}`]);
    expect(candidates).toMatchObject([
      { source: 'Comitê Gestor do IBS', publishedAt: '2026-12-30', link: asked[1] },
    ]);
  });

  it('sem a página da notícia, ela entra sem a data', async () => {
    const { candidates, failures } = await read({ '/inicial': HOME });
    expect(failures).toEqual([]);
    expect(candidates).toMatchObject([{ publishedAt: null }]);
  });

  it('não abre link que leva a outro site', async () => {
    const away = HOME.replaceAll(SPLIT_PAYMENT, 'https://outro.exemplo/noticia');
    const { asked, candidates } = await read({ '/inicial': away });
    expect(asked).toEqual([`${SITE}/inicial`]);
    expect(candidates).toHaveLength(1);
  });
});

describe('fazenda-noticias', () => {
  it('lê a raiz das notícias da Fazenda com o leitor de listagem do gov.br', () => {
    const source = NEWS_SOURCES.find((s) => s.name === 'fazenda-noticias')!;
    const html = `<ul class="noticias"><li><div class="conteudo">
      <h2 class="titulo"><a href="https://www.gov.br/fazenda/pt-br/assuntos/noticias/2026/dezembro/fazenda-e-cgibs-aperfeicoam-regulamento">Fazenda e CGIBS aperfeiçoam regulamento da CBS e do IBS</a></h2>
      <span class="descricao"><span class="data">03/12/2026</span><span> - </span>Mudanças facilitam a implementação.</span>
    </div></li><li><div class="conteudo">
      <h2 class="titulo"><a href="https://www.gov.br/fazenda/pt-br/assuntos/noticias/2026/dezembro/tesouro-calendario">Tesouro Nacional publica o calendário de divulgações</a></h2>
      <span class="descricao"><span class="data">21/12/2026</span><span> - </span>Calendário.</span>
    </div></li></ul>`;
    expect(sourceCandidates(source, html)).toEqual([
      expect.objectContaining({
        title: 'Fazenda e CGIBS aperfeiçoam regulamento da CBS e do IBS',
        source: 'Ministério da Fazenda',
        publishedAt: '2026-12-03',
      }),
    ]);
  });
});

describe('página malformada', () => {
  it('não trava a leitura', () => {
    const page = `class="lista-publicacoes-modular-2__item__corpo"${'<h4 class="lista-publicacoes-modular-2__item__titulo"><a href="x"'.repeat(20_000)}${'<p'.repeat(200_000)}`;
    const started = performance.now();
    expect(parseCgibsNews(page)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
