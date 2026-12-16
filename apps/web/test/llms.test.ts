// @vitest-environment node
// Lê e grava num diretório temporário: o URL do jsdom não serve para o fs.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildLlmsFiles,
  decodeEntities,
  pageMeta,
  renderLlmsTxt,
  sitemapUrls,
} from '../scripts/llms.js';

const SITE = 'https://exemplo.dev/monitor/';
const REPO = 'https://github.com/exemplo/monitor';

function page(title: string, description: string): string {
  return `<!doctype html><html><head><title>${title}</title><meta name="description" content="${description}"></head><body></body></html>`;
}

describe('decodeEntities', () => {
  it('desfaz as entidades que o React escreve', () => {
    expect(decodeEntities('A &amp; B &quot;c&quot; &#39;d&#39; &#x41;')).toBe(`A & B "c" 'd' A`);
  });

  it('deixa como está a entidade que não conhece', () => {
    expect(decodeEntities('&naoexiste;')).toBe('&naoexiste;');
  });
});

describe('pageMeta', () => {
  it('lê o título e a descrição da página', () => {
    expect(pageMeta(page('Status &amp; mais', 'Descrição &quot;boa&quot;'))).toEqual({
      title: 'Status & mais',
      description: 'Descrição "boa"',
    });
  });

  it('devolve undefined no que a página não tem', () => {
    expect(pageMeta('<html></html>')).toEqual({ title: undefined, description: undefined });
  });
});

describe('sitemapUrls', () => {
  it('lê as URLs na ordem do sitemap', () => {
    const xml = `<urlset><url><loc>${SITE}</loc></url><url><loc>${SITE}a/</loc></url></urlset>`;
    expect(sitemapUrls(xml)).toEqual([SITE, `${SITE}a/`]);
  });
});

describe('renderLlmsTxt', () => {
  it('segue o formato do llmstxt.org: H1, resumo e seções H2 de links', () => {
    const text = renderLlmsTxt({
      name: 'Monitor',
      siteUrl: SITE,
      repoUrl: REPO,
      pages: [
        { url: SITE, title: 'Home', description: 'Resumo do site.' },
        { url: `${SITE}noticias/`, title: 'Notícias [hoje]', description: 'Notas.' },
        { url: `${SITE}sefaz-mt/`, title: 'SEFAZ-MT', description: 'Mato Grosso.' },
      ],
      data: [],
      packages: [{ url: 'https://www.npmjs.com/package/x', title: 'x', description: 'Pacote.' }],
      docs: [{ url: `${REPO}#readme`, title: 'README' }],
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe('# Monitor');
    expect(lines[2]).toBe('> Resumo do site.');
    expect(text).toContain(`## Páginas\n\n- [Home](${SITE}): Resumo do site.`);
    expect(text).toContain(`- [Notícias hoje](${SITE}noticias/): Notas.`);
    expect(text).toContain(`## Status por estado\n\n- [SEFAZ-MT](${SITE}sefaz-mt/): Mato Grosso.`);
    expect(text).toContain('## Pacotes npm');
    expect(text).toContain(`- [README](${REPO}#readme)\n`);
    // Seção sem item não aparece.
    expect(text).not.toContain('## Dados abertos e API');
    // Uma página de UF não entra entre as abas.
    expect(text.indexOf('sefaz-mt')).toBeGreaterThan(text.indexOf('## Status por estado'));
  });
});

describe('buildLlmsFiles', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('monta o llms.txt e o llms-full.txt a partir do dist/ e do repositório', () => {
    dir = mkdtempSync(join(tmpdir(), 'llms-'));
    const dist = join(dir, 'dist');
    const repo = join(dir, 'repo');
    mkdirSync(join(dist, 'noticias'), { recursive: true });
    mkdirSync(join(dist, 'data'), { recursive: true });
    mkdirSync(join(repo, 'packages', 'cli'), { recursive: true });
    mkdirSync(join(repo, 'packages', 'interno'), { recursive: true });
    writeFileSync(
      join(dist, 'sitemap.xml'),
      `<urlset><url><loc>${SITE}</loc></url><url><loc>${SITE}noticias/</loc></url><url><loc>${SITE}sumiu/</loc></url></urlset>`
    );
    writeFileSync(join(dist, 'index.html'), page('Home', 'Resumo do site.'));
    writeFileSync(join(dist, 'noticias', 'index.html'), page('Notícias', 'Notas.'));
    writeFileSync(join(dist, 'data', 'status.json'), '{}');
    writeFileSync(join(repo, 'README.md'), '# Projeto\n\nTexto do README.\n');
    writeFileSync(
      join(repo, 'packages', 'cli', 'package.json'),
      JSON.stringify({ name: '@x/cli', description: 'A CLI.' })
    );
    writeFileSync(join(repo, 'packages', 'cli', 'README.md'), '# CLI\n\nComo usar.\n');
    writeFileSync(
      join(repo, 'packages', 'interno', 'package.json'),
      JSON.stringify({ name: '@x/interno', private: true })
    );

    const files = buildLlmsFiles({ distDir: dist, repoDir: repo, repoUrl: REPO });
    expect(files.map((f) => f.path)).toEqual(['llms.txt', 'llms-full.txt']);
    const [llms, full] = files.map((f) => f.content);

    expect(llms).toContain('> Resumo do site.');
    expect(llms).toContain(`- [Notícias](${SITE}noticias/): Notas.`);
    // Página do sitemap sem HTML no dist/ fica de fora.
    expect(llms).not.toContain('sumiu');
    // Só os dados que este build gerou.
    expect(llms).toContain(`(${SITE}data/status.json)`);
    expect(llms).not.toContain('openapi.json');
    // Pacote privado não é publicado no npm.
    expect(llms).toContain('[@x/cli](https://www.npmjs.com/package/@x/cli): A CLI.');
    expect(llms).not.toContain('@x/interno');
    expect(llms).toContain(`(${SITE}llms-full.txt)`);

    expect(full).toContain('Texto do README.');
    expect(full).toContain(`Fonte: ${REPO}/tree/main/packages/cli#readme\n\n# CLI\n\nComo usar.`);
  });

  it('não gera nada sem páginas no sitemap', () => {
    dir = mkdtempSync(join(tmpdir(), 'llms-'));
    writeFileSync(join(dir, 'sitemap.xml'), '<urlset></urlset>');
    expect(buildLlmsFiles({ distDir: dir, repoDir: dir, repoUrl: REPO })).toEqual([]);
  });
});
