import { describe, expect, it } from 'vitest';
import {
  parseSvrsMaintenanceWindow,
  parseSvrsPublications,
} from '../../src/technical-notes/TechnicalNotesParser.js';
import { loadFixture } from '../helpers/fixtures.js';

const PAGE = 'https://dfe-portal.svrs.rs.gov.br/Bpe/Avisos';

/** Marcação real do portal do BP-e no SVRS, com o texto encurtado. */
const article = (anchor: string, date: string, body: string) => `
<article class="conteudo-lista__item clearfix">
  <header>
    <ul class="lista-categoria"><li><a class="label">SEFAZ Virtual RS</a></li></ul>
    <time class="conteudo-lista__item__datahora" datetime="${date}">${date}</time>
    <h2 class="conteudo-lista__item__titulo">${anchor}</h2>
  </header>
  <p><p>${body}</p></p>
</article>`;

describe('parseSvrsPublications', () => {
  it('lê o aviso com a página própria, a data e o texto sem o cabeçalho', () => {
    const html = article(
      '<a id="#3023" style="pointer-events:none" href="#">Implantada NT 2026.004</a>',
      '04/12/2026',
      'Homologação atualizada.</p><p>Produção em 14dez.'
    );
    expect(parseSvrsPublications(html, PAGE)).toEqual([
      {
        title: 'Implantada NT 2026.004',
        link: `${PAGE}/3023`,
        publishedAt: '2026-12-04',
        summary: 'Homologação atualizada. Produção em 14dez.',
        agency: 'SEFAZ Virtual RS',
      },
    ]);
  });

  it('monta o endereço do pacote de schemas a partir do onclick', () => {
    const html = article(
      `<a href="#" onclick="download_arquivo_estatico('BPE', 2, 'PL_BPe.zip');">Schemas NT 2026.006</a>`,
      ' 17/12/2026',
      'Schemas que acompanham a NT'
    );
    const [item] = parseSvrsPublications(html, PAGE);
    expect(item?.link).toBe(
      'https://dfe-portal.svrs.rs.gov.br/BPE/DownloadArquivoEstatico/?sistema=BPE&tipoArquivo=2&nomeArquivo=PL_BPe.zip'
    );
    expect(item?.publishedAt).toBe('2026-12-17');
  });

  it('lê o órgão, a data e o texto de avisos reais, sem a folha de estilo do Word', () => {
    const avisos = parseSvrsPublications(loadFixture('svrs-avisos/bpe.html'), PAGE);
    expect(avisos.map(({ agency, publishedAt }) => [agency, publishedAt])).toEqual([
      ['SVRS', '2019-07-09'],
      ['SEFAZ-RS', '2018-02-08'],
    ]);
    expect(avisos[0]?.summary).toMatch(/^Neste dia será executada uma parada/);
  });
});

describe('parseSvrsMaintenanceWindow', () => {
  const html = loadFixture('svrs-avisos/nfe.html');

  it('devolve o texto do quadro, sem o parágrafo que explica a janela', () => {
    expect(parseSvrsMaintenanceWindow(html)).toBe(
      'Não há manutenção prevista para o próximo Domingo'
    );
  });

  it('devolve como veio um texto que não conhece, em qualquer marcação', () => {
    const other = html.replace(
      /<div class="bg-warning.*<\/div>/,
      '<ul><li>Haverá manutenção</li><li>Domingo &lt;27/12&gt;</li></ul>'
    );
    expect(parseSvrsMaintenanceWindow(other)).toBe('Haverá manutenção Domingo <27/12>');
  });

  it('devolve null sem o quadro ou com ele vazio', () => {
    expect(parseSvrsMaintenanceWindow('<html><body></body></html>')).toBeNull();
    expect(
      parseSvrsMaintenanceWindow(html.replace(/<div class="bg-warning.*<\/div>/, ''))
    ).toBeNull();
  });
});
