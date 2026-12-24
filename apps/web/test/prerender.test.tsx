// @vitest-environment node
// Ambiente node de propósito: é onde o prerender roda no build. Um componente
// que toque em window/document/localStorage durante o render quebra aqui.
import { DocumentType } from '@monitor-sefaz/catalog';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { prerender } from '../src/entry-server.js';
import { DOCUMENTS } from '../src/lib/ufFacts.js';
import { reportsFileFixture } from './reportsFixture.js';

const TEMPLATE = `<!doctype html>
<html lang="pt-BR">
  <head>
    <!--app-head--><title>Monitor SEFAZ</title><!--/app-head-->
  </head>
  <body>
    <div id="root"><!--app-html--></div>
  </body>
</html>`;

const LASTMOD = '2026-09-23T10:00:00-03:00';

/**
 * Conteúdo de um arquivo gerado, sem os `<!-- -->` que o React põe entre nós de
 * texto vizinhos ("Status da <!-- -->SEFAZ-SP"). Crawlers ignoram comentários;
 * tirá-los deixa as asserções sobre o texto como o leitor o vê.
 */
function file(files: ReturnType<typeof prerender>, path: string): string {
  const found = files.find((f) => f.path === path);
  if (!found) throw new Error(`prerender não gerou ${path}`);
  return found.content.replaceAll('<!-- -->', '');
}

describe('prerender', () => {
  const files = prerender({
    template: TEMPLATE,
    siteUrl: 'https://exemplo.com.br/monitor',
    lastmod: LASTMOD,
  });

  it('troca o bloco de metadados do template pelo da página', () => {
    const html = file(files, 'index.html');
    expect(html).not.toContain('<!--app-head-->');
    expect(html).not.toContain('<title>Monitor SEFAZ</title>');
    expect(html).toContain('<link rel="canonical" href="https://exemplo.com.br/monitor/" />');
  });

  it('entrega o conteúdo da home no HTML, sem depender de JS', () => {
    const html = file(files, 'index.html');
    expect(html).not.toContain('<!--app-html-->');
    expect(html).toMatch(/<h1 class="[^"]*">\s*Monitor SEFAZ\s*<\/h1>/);
    expect(html).toContain('Acompanhe ao vivo a autorização de NF-e');
    // O status ao vivo ainda depende do fetch: no HTML vai o estado de espera.
    expect(html).toContain('Carregando…');
  });

  it('deixa os paths do mapa de fora do HTML (vêm na hidratação)', () => {
    const html = file(files, 'index.html');
    expect(html).toMatch(/<svg viewBox="0 0 620 640"[^>]*><\/svg>/);
  });

  it('gera a home, as abas, o registro de ocorrência e uma página por UF', () => {
    const pages = files.filter((f) => f.path.endsWith('index.html')).map((f) => f.path);
    expect(pages).toHaveLength(41);
    expect(pages).toContain('contingencia/index.html');
    expect(pages).toContain('noticias/index.html');
    expect(pages).toContain('disponibilidade/index.html');
    expect(pages).toContain('ocorrencias/index.html');
    expect(pages).toContain('sefaz-sp/index.html');
    expect(pages).toContain('sefaz-to/index.html');
  });

  it('gera a página do registro de ocorrência fora do índice e do sitemap', () => {
    const html = file(files, 'ocorrencia/index.html');
    expect(html).toContain('data-page="ocorrencia"');
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).toContain('<title>Registro de ocorrência | Monitor SEFAZ</title>');
    expect(html).toContain('Carregando a ocorrência…');
    expect(file(files, 'sitemap.xml')).not.toContain('/ocorrencia/');
    expect(file(files, 'ocorrencias/index.html')).not.toContain('noindex');
  });

  it('põe metadados próprios na página da UF', () => {
    const html = file(files, 'sefaz-mg/index.html');
    expect(html).toContain('<title>SEFAZ-MG fora do ar ou instável? Status da NF-e hoje</title>');
    expect(html).toContain(
      '<link rel="canonical" href="https://exemplo.com.br/monitor/sefaz-mg/" />'
    );
    expect(html).toContain(
      '<meta property="og:url" content="https://exemplo.com.br/monitor/sefaz-mg/" />'
    );
    expect(html).toContain('"@type":"BreadcrumbList"');
  });

  it('entrega o conteúdo da UF no HTML, sem depender de JS', () => {
    const html = file(files, 'sefaz-sp/index.html');
    expect(html).toContain('data-page="sefaz-sp"');
    expect(html).toContain('Status da SEFAZ-SP agora');
    expect(html).toContain('Quem autoriza os documentos fiscais de São Paulo');
    expect(html).toContain('Autorizador próprio do estado');
    expect(html).toContain('A NF-e de São Paulo é autorizada pela própria SEFAZ-SP');
    expect(html).toContain('Na NF-e, a contingência de São Paulo é o SVC-AN.');
    expect(html).toContain('No CT-e, a contingência de São Paulo é o SVC-RS');
    expect(html).toContain('(tpEmis 7)');
    expect(html).toContain('O que fazer quando a SEFAZ-SP cai');
    expect(html).toContain('Carregando o status ao vivo…');
  });

  it('pré-renderiza um card de espera por documento da UF, para a grade não pular (CLS)', () => {
    const html = file(files, 'sefaz-sp/index.html');
    // 6 cards de espera, um por documento do catálogo, e a linha de status do topo.
    expect(html.match(/aria-busy="true"/g)).toHaveLength(DOCUMENTS.length + 1);
    expect(html).toContain('alt="Bandeira de São Paulo"');
    expect(html).toContain('>BP-e<');
  });

  it('pré-renderiza a grade dos 27 estados na home, com link para a página de cada um', () => {
    const html = file(files, 'index.html');
    // Um cartão por estado, à espera do status; é também o caminho da home
    // para as páginas por UF.
    expect(new Set(html.match(/href="\/sefaz-[a-z]{2}\/"/g)).size).toBe(27);
    expect(html).toMatch(/São Paulo<\/span><\/span><\/span><span[^>]*>(<[^>]+>)*Carregando…/);
    expect(html).toContain('class="skeleton');
    expect(html.match(/aria-busy="true"/g)).toHaveLength(2);
  });

  it('diz quem cai junto quando o autorizador é compartilhado', () => {
    const html = file(files, 'sefaz-ac/index.html');
    expect(html).toContain('A NF-e do Acre é autorizada pelo');
    expect(html).toContain('Sefaz Virtual do Rio Grande do Sul');
    expect(html).toContain('href="/sefaz-to/"');
    const ma = file(files, 'sefaz-ma/index.html');
    expect(ma).toContain('A NF-e do Maranhão é autorizada pelo');
    expect(ma).toContain('que não atende outros estados');
    expect(ma).toContain('Na NF-e, a contingência do Maranhão é o SVC-RS.');
  });

  it('liga cada página às outras 26 UFs, sem link para si mesma', () => {
    const html = file(files, 'sefaz-rs/index.html');
    const links = new Set(html.match(/href="\/sefaz-[a-z]{2}\/"/g));
    expect(links.has('href="/sefaz-rs/"')).toBe(false);
    expect(links.size).toBe(26);
    expect(html).toContain('aria-current="page"');
  });

  it('põe o botão de estrela no header de todas as páginas', () => {
    for (const path of ['index.html', 'sefaz-sp/index.html', 'sefaz-am/index.html']) {
      const html = file(files, path);
      expect(html).toContain('href="https://github.com/felipesauer/monitor-sefaz" target="_blank"');
      expect(html).toContain('Star no GitHub');
    }
  });

  it('liga a home às 27 páginas por UF', () => {
    const html = file(files, 'index.html');
    expect(new Set(html.match(/href="\/sefaz-[a-z]{2}\/"/g)).size).toBe(27);
  });

  it('gera o sitemap com todas as páginas e lastmod', () => {
    const sitemap = file(files, 'sitemap.xml');
    expect(sitemap.match(/<url>/g)).toHaveLength(40);
    expect(sitemap).toContain('<loc>https://exemplo.com.br/monitor/contingencia/</loc>');
    expect(sitemap).toContain('<loc>https://exemplo.com.br/monitor/</loc>');
    expect(sitemap).toContain('<loc>https://exemplo.com.br/monitor/sefaz-sp/</loc>');
    expect(sitemap.match(new RegExp(`<lastmod>${LASTMOD}</lastmod>`, 'g'))).toHaveLength(40);
  });

  it('entrega a aba de contingência no HTML, com a referência que não depende de JS', () => {
    const html = file(files, 'contingencia/index.html');
    expect(html).toContain('data-page="contingencia"');
    expect(html).toContain(
      '<title>SEFAZ em contingência hoje? SVC-AN, SVC-RS, SVC-SP e EPEC</title>'
    );
    expect(html).toContain('Contingência da SEFAZ por documento e estado');
    expect(html).toContain('Para qual SVC vai a NF-e de cada estado');
    expect(html).toContain('Para qual SVC vai o CT-e de cada estado');
    expect(html).toContain('Atende 21 estados no CT-e.');
    expect(html).toContain('Como emitir em contingência, por documento');
    expect(html).toContain('(tpEmis 9)');
    expect(html).toContain('Antes de entrar em contingência');
    expect(html).toContain('Carregando o status ao vivo…');
    // A matriz liga cada linha à página da UF.
    expect(new Set(html.match(/href="\/sefaz-[a-z]{2}\/"/g)).size).toBe(27);
  });

  it('entrega a aba de notícias com metadados próprios', () => {
    const html = file(files, 'noticias/index.html');
    expect(html).toContain('data-page="noticias"');
    expect(html).toContain(
      '<link rel="canonical" href="https://exemplo.com.br/monitor/noticias/" />'
    );
    expect(html).toContain('Notícias da SEFAZ e dos documentos fiscais');
    expect(html).toContain('Carregando as publicações…');
  });

  it('entrega a aba de integrações no HTML, e não o painel', () => {
    const html = file(files, 'integracoes/index.html');
    expect(html).toContain('data-page="integracoes"');
    expect(html).toContain('Leve o status da SEFAZ para o seu sistema');
    expect(html).not.toMatch(/<h1 class="[^"]*">\s*Monitor SEFAZ\s*<\/h1>/);
  });

  it('entrega a página da NFS-e Nacional no HTML', () => {
    const html = file(files, 'nfse-nacional/index.html');
    expect(html).toContain('data-page="nfse-nacional"');
    expect(html).toContain('A NFS-e Nacional está no ar?');
    expect(html).toContain(
      '<link rel="canonical" href="https://exemplo.com.br/monitor/nfse-nacional/" />'
    );
  });

  it('anuncia o RSS da NFS-e na página dela e só gera o feed com o nfse.json', () => {
    expect(file(files, 'nfse-nacional/index.html')).toContain(
      '<link rel="alternate" type="application/rss+xml" title="Monitor SEFAZ: quedas da NFS-e Nacional" href="https://exemplo.com.br/monitor/nfse-nacional/feed.xml" />'
    );
    expect(files.some((f) => f.path === 'nfse-nacional/feed.xml')).toBe(false);
    const withNfse = prerender({
      template: TEMPLATE,
      siteUrl: 'https://exemplo.com.br/monitor',
      lastmod: LASTMOD,
      nfse: {
        v: 1,
        measuredAt: '2026-12-15T12:00:00.000Z',
        start: '2026-12-14T12:15:00.000Z',
        stepMinutes: 15,
        services: [],
        incidents: [
          { id: 'sefin', name: 'Sefin Nacional', start: '2026-12-15T11:00:00.000Z', end: null },
        ],
      },
    });
    expect(file(withNfse, 'nfse-nacional/feed.xml')).toContain(
      '<title>[NFS-e] Sefin Nacional: fora do ar</title>'
    );
    const invalid = prerender({ template: TEMPLATE, lastmod: LASTMOD, nfse: { v: 9 } });
    expect(invalid.some((f) => f.path === 'nfse-nacional/feed.xml')).toBe(false);
  });

  it('sem relatórios, gera só o índice deles, sem feed', () => {
    const html = file(files, 'relatorios/index.html');
    expect(html).toContain('data-page="relatorios"');
    expect(html).toContain('Relatórios mensais da SEFAZ');
    expect(files.some((f) => f.path === 'relatorios/feed.xml')).toBe(false);
    expect(html).not.toContain('seed-monthly-reports');
  });

  describe('com relatórios mensais', () => {
    const withReports = prerender({
      template: TEMPLATE,
      siteUrl: 'https://exemplo.com.br/monitor',
      lastmod: LASTMOD,
      reports: reportsFileFixture(['2026-11', '2026-12']),
    });

    it('gera uma página fixa por mês, com o conteúdo no HTML', () => {
      const html = file(withReports, 'relatorios/2026-11/index.html');
      expect(html).toContain('data-page="relatorio-2026-11"');
      expect(html).toContain('<title>SEFAZ em novembro de 2026: disponibilidade e quedas');
      expect(html).toContain('Relatório de novembro de 2026');
      expect(html).toContain('Por estado');
      expect(html).toContain('São Paulo');
      expect(html).toContain('Ocorrências mais longas');
      expect(html).not.toContain('Carregando o relatório');
      // O mês seguinte e o índice ligam entre si.
      expect(html).toContain('href="/relatorios/2026-12/"');
      expect(file(withReports, 'relatorios/2026-12/index.html')).toContain(
        'href="/relatorios/2026-11/"'
      );
    });

    it('embute os relatórios no head para a hidratação bater com o HTML', () => {
      const html = file(withReports, 'relatorios/index.html');
      expect(html).toMatch(/<script type="application\/json" id="seed-monthly-reports">\{"v":1/);
      expect(html).toContain('href="/relatorios/2026-11/"');
      expect(file(withReports, 'index.html')).not.toContain('seed-monthly-reports');
    });

    it('põe os meses no sitemap e gera o feed dos relatórios', () => {
      const sitemap = file(withReports, 'sitemap.xml');
      expect(sitemap.match(/<url>/g)).toHaveLength(42);
      expect(sitemap).toContain('<loc>https://exemplo.com.br/monitor/relatorios/2026-11/</loc>');
      const feed = file(withReports, 'relatorios/feed.xml');
      expect(feed).toContain('<title>Relatório de dezembro de 2026</title>');
      expect(feed.indexOf('dezembro')).toBeLessThan(feed.indexOf('novembro'));
    });

    it('ignora um arquivo de relatórios inválido', () => {
      const invalid = prerender({
        template: TEMPLATE,
        lastmod: LASTMOD,
        reports: { v: 2, months: 'x' },
      });
      expect(invalid.some((f) => f.path.startsWith('relatorios/2026'))).toBe(false);
      expect(invalid.some((f) => f.path === 'relatorios/feed.xml')).toBe(false);
    });
  });

  it('não cai no painel em nenhuma página além da home', () => {
    const home = /<h1 class="[^"]*">\s*Monitor SEFAZ\s*<\/h1>/;
    const others = files
      .map((f) => f.path)
      .filter((name) => name.endsWith('index.html') && name !== 'index.html');
    expect(others.length).toBeGreaterThan(30);
    for (const name of others) expect(file(files, name), name).not.toMatch(home);
  });

  it('gera a página de endereço não encontrado em português, fora do sitemap', () => {
    const html = file(files, '404.html');
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('<h1>Página não encontrada</h1>');
    expect(html).toContain('content="noindex"');
    expect(html).toContain('>Mato Grosso</a>');
    // Aparece em qualquer caminho: um link relativo quebraria em /a/b/.
    for (const [, href] of html.matchAll(/href="([^"]*)"/g)) expect(href).toMatch(/^\//);
    expect(file(files, 'sitemap.xml')).not.toContain('404');
  });

  it('marca a aba atual no menu do cabeçalho', () => {
    expect(file(files, 'index.html')).toMatch(/href="\/" aria-current="page"[^>]*>Painel</);
    expect(file(files, 'noticias/index.html')).toMatch(
      /href="\/noticias\/" aria-current="page"[^>]*>Notícias</
    );
    expect(file(files, 'sefaz-sp/index.html')).toContain('href="/contingencia/"');
  });

  it('gera o robots.txt com o sitemap da URL pública', () => {
    const robots = file(files, 'robots.txt');
    expect(robots).toContain('Sitemap: https://exemplo.com.br/monitor/sitemap.xml');
    expect(robots).toContain('User-agent: *');
  });

  it('põe as tags de verificação em todas as páginas quando configuradas', () => {
    const verified = prerender({
      template: TEMPLATE,
      lastmod: LASTMOD,
      verification: { google: '<meta name="google-site-verification" content="g-123" />' },
    });
    const pages = verified.filter((f) => f.path.endsWith('index.html'));
    expect(pages).toHaveLength(41);
    for (const page of pages) {
      expect(page.content).toContain('<meta name="google-site-verification" content="g-123" />');
    }
    expect(file(files, 'index.html')).not.toContain('google-site-verification');
  });

  it('grava o arquivo de verificação do Google quando é esse o método', () => {
    const verified = prerender({
      template: TEMPLATE,
      lastmod: LASTMOD,
      verification: { google: 'google0123456789abcdef.html' },
    });
    expect(file(verified, 'google0123456789abcdef.html')).toBe(
      'google-site-verification: google0123456789abcdef.html'
    );
    expect(file(verified, 'index.html')).not.toContain('google-site-verification');
    expect(files.some((f) => f.path.startsWith('google'))).toBe(false);
  });

  it('falha alto se o index.html perdeu os marcadores', () => {
    expect(() => prerender({ template: '<html></html>', lastmod: LASTMOD })).toThrow(
      /marcadores do prerender/
    );
  });
  it('com os dados da coleta, publica o feed RSS e os selos', () => {
    const generatedAt = '2026-12-15T12:00:00.000Z';
    const withData = prerender({
      template: TEMPLATE,
      siteUrl: 'https://exemplo.com.br/monitor',
      lastmod: LASTMOD,
      data: {
        status: { environment: 'production', generatedAt, services: [] },
        history: { updatedAt: generatedAt, series: {} },
      },
    });
    expect(file(withData, 'feed.xml')).toContain('<rss version="2.0"');
    expect(file(withData, 'sefaz-mt/feed.xml')).toContain('ocorrências na SEFAZ-MT');
    expect(file(withData, 'sefaz-mt/index.html')).toContain(
      'title="Monitor SEFAZ: ocorrências na SEFAZ-MT" href="https://exemplo.com.br/monitor/sefaz-mt/feed.xml"'
    );
    expect(file(withData, 'index.html')).toContain(
      'type="application/rss+xml" title="Monitor SEFAZ: ocorrências" href="https://exemplo.com.br/monitor/feed.xml"'
    );
    expect(files.some((f) => f.path === 'feed.xml')).toBe(false);
  });

  describe('de onde saem as ocorrências do RSS', () => {
    const generatedAt = '2026-12-15T12:00:00.000Z';
    const at = (time: string) => `2026-12-15T${time}:00.000Z`;
    const point = (time: string, state: 'OPERATIONAL' | 'DOWN') => ({
      timestamp: at(time),
      state,
      cStat: null,
      latencyMs: 100,
    });
    const base = {
      template: TEMPLATE,
      siteUrl: 'https://exemplo.com.br/monitor',
      lastmod: LASTMOD,
      data: {
        status: {
          environment: 'production' as const,
          generatedAt,
          services: [
            {
              id: 'NFe:MT',
              document: DocumentType.NFe,
              uf: 'MT',
              authorizer: 'MT',
              environment: 'production' as const,
              state: 'OPERATIONAL' as const,
              cStat: null,
              xMotivo: null,
              latencyMs: 100,
              error: null,
              checkedAt: generatedAt,
            },
          ],
        },
        history: {
          updatedAt: generatedAt,
          series: { 'NFe:MT': [point('10:20', 'DOWN'), point('11:20', 'OPERATIONAL')] },
        },
      },
    };
    const run = {
      id: 'NFe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: at('10:10'),
      end: at('10:35'),
    };
    const incidents = { v: 1, since: at('00:00'), updatedAt: generatedAt, runs: [run] };
    afterEach(() => vi.restoreAllMocks());

    it('do incidents.json, sem aviso', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const withArchive = prerender({ ...base, incidents });
      for (const path of ['feed.xml', 'sefaz-mt/feed.xml']) {
        expect(file(withArchive, path)).toContain(`NFe:MT:${at('10:10')}</guid>`);
      }
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      ['ausente', undefined],
      ['inválido', { v: 1, runs: 'x' }],
      ['inválido', { v: 1, since: new Date(0).toISOString(), updatedAt: generatedAt, runs: [] }],
    ])('com ele %s, do histórico e com um aviso, em vez de vazio', (word, incidentsFile) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const without = prerender({ ...base, incidents: incidentsFile });
      expect(file(without, 'feed.xml')).toContain(`NFe:MT:${at('10:20')}</guid>`);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(`incidents.json ${word}`));
    });
  });

  it('publica o quadro embutível', () => {
    expect(file(files, 'embed.html')).toContain("fetch('data/status.json'");
  });

  it('publica o openapi.json da API do Worker', () => {
    const doc = JSON.parse(file(files, 'openapi.json')) as { info: { description: string } };
    expect(doc.info.description).toContain('https://exemplo.com.br/monitor/');
  });
});

describe('o HTML pronto não depende da hora em que foi montado', () => {
  afterEach(() => vi.useRealTimers());

  // Quem abre a página horas depois do build hidrata esse HTML: se um texto dependesse do
  // relógio, o React acusaria a diferença (erro 418) e montaria a página toda de novo.
  it('é igual em horas e dias diferentes', () => {
    const pagesAt = (now: string) => {
      vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
      return prerender({ template: TEMPLATE, siteUrl: 'https://exemplo.com.br/', lastmod: LASTMOD })
        .filter((f) => f.path.endsWith('index.html'))
        .map((f) => [f.path, f.content] as const);
    };
    const later = new Map(pagesAt('2026-12-27T10:47:00Z'));
    const changed = pagesAt('2026-12-23T13:05:00Z')
      .filter(([path, content]) => later.get(path) !== content)
      .map(([path]) => path);
    expect(changed).toEqual([]);
    expect(later.size).toBeGreaterThan(30);
  });
});
