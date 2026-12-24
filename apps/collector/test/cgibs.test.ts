import { describe, it, expect } from 'vitest';
import { parseCgibsNews } from '../src/cgibs.js';
import { NEWS_SOURCES, sourceCandidates } from '../src/newsSources.js';

// Trecho real do JSON de /_service/conteudo/pagedlistfilho?id=104 (21/12/2026, enxugado).
const BODY = `<div class="artigo__listapaginas">
  <div class="artigo__listapaginas__item">
    <a href="/mni" target=_self><figure><img src="/upload/x.jpeg" alt="RFB e CGIBS" /></figure></a>
    <div class="artigo__listapaginas__item__corpo">
      <time class="conteudo-lista__item__datahora" datetime="2026-12-19T16:04:00-0300">
        19/12/2026 - 16h04min
      </time>
      <h3 class="artigo__listapaginas__item__titulo">
        <a href="/mni" target=_self>Comit&ecirc; Gestor do IBS, Minist&eacute;rio da Fazenda e AGU preparam acordo para adiamento da Reforma Tribut&aacute;ria</a>
      </h3>
      <p class="artigo__listapaginas__item__descricao">Caso o Acordo seja acolhido pelo STF, o per&iacute;odo de testes ser&aacute; prorrogado at&eacute; 1&ordm; de mar&ccedil;o de 2027.</p>
    </div>
  </div>
  <div class="artigo__listapaginas__item">
    <div class="artigo__listapaginas__item__corpo">
      <time class="conteudo-lista__item__datahora" datetime="2026-12-10T09:00:00-0300">10/12/2026</time>
      <h3 class="artigo__listapaginas__item__titulo"><a href="/posse-conselho">Conselho Superior toma posse</a></h3>
    </div>
  </div>
</div>`;
const JSON_BODY = JSON.stringify({ recordcount: 2, pagecount: 1, page: '1', body: BODY });

describe('parseCgibsNews', () => {
  it('lê título, link absoluto, data e resumo, decodificando os acentos', () => {
    expect(parseCgibsNews(JSON_BODY)).toEqual([
      {
        title:
          'Comitê Gestor do IBS, Ministério da Fazenda e AGU preparam acordo para adiamento da Reforma Tributária',
        link: 'https://www.cgibs.gov.br/mni',
        publishedAt: '2026-12-19',
        summary:
          'Caso o Acordo seja acolhido pelo STF, o período de testes será prorrogado até 1º de março de 2027.',
      },
      {
        title: 'Conselho Superior toma posse',
        link: 'https://www.cgibs.gov.br/posse-conselho',
        publishedAt: '2026-12-10',
      },
    ]);
  });

  it('resposta que não é o JSON esperado não traz nada (a fonte acusa a mudança)', () => {
    expect(parseCgibsNews('<html>erro</html>')).toEqual([]);
    expect(parseCgibsNews('{"recordcount":0}')).toEqual([]);
  });

  it('a fonte deixa só o que trata da reforma ou de DF-e', () => {
    const source = NEWS_SOURCES.find((s) => s.name === 'cgibs-noticias')!;
    expect(sourceCandidates(source, JSON_BODY).map((c) => [c.source, c.title])).toEqual([
      [
        'Comitê Gestor do IBS',
        'Comitê Gestor do IBS, Ministério da Fazenda e AGU preparam acordo para adiamento da Reforma Tributária',
      ],
    ]);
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
    const page = JSON.stringify({
      body: `class="artigo__listapaginas__item__corpo"${'<h3 class="artigo__listapaginas__item__titulo"><a href="x"'.repeat(20_000)}${'<time'.repeat(200_000)}`,
    });
    const started = performance.now();
    expect(parseCgibsNews(page)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
