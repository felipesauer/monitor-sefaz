/**
 * Pré-render das páginas, depois do `vite build` e do build SSR.
 *
 * O que renderizar, os metadados e o sitemap ficam em src/entry-server.tsx,
 * que é tipado e testado; aqui é só a E/S: ler o index.html do build do
 * cliente, gravar as páginas em dist/ e apagar o bundle SSR, que não é
 * publicado.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withContentSecurityPolicy } from './csp.js';
import { buildLlmsFiles } from './llms.js';

// Renderiza com o React de produção. O de desenvolvimento gera o mesmo HTML,
// só que mais devagar e com avisos no log do build.
process.env.NODE_ENV ??= 'production';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const distDir = join(webDir, 'dist');
const ssrDir = join(webDir, 'dist-ssr');

/**
 * Data do último commit que mudou o conteúdo das páginas: o código do site e
 * os dados do catalog. É o lastmod do sitemap.
 *
 * A data do build não serve: o deploy roda a cada coleta (5 min), mas esses
 * commits só trocam os JSONs de public/data, que o HTML não embute. Um lastmod
 * que muda sem o conteúdo mudar ensina o buscador a ignorá-lo. No CI, isto
 * depende do checkout com histórico (fetch-depth: 0 no deploy-pages.yml).
 */
function contentLastModified() {
  try {
    const date = execFileSync(
      'git',
      [
        'log',
        '-1',
        '--format=%cI',
        '--',
        'src',
        'index.html',
        'scripts',
        '../../packages/catalog/src',
      ],
      { cwd: webDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    if (date) return date;
  } catch {
    // Sem git (ex.: build a partir de um tarball): cai na data do build.
  }
  return new Date().toISOString();
}

/**
 * status.json e history.json desta coleta, já copiados de public/data para
 * dist/data pelo vite build. Ausentes ou ilegíveis, o feed e os selos ficam
 * de fora e as páginas saem normalmente.
 */
function collectedData() {
  try {
    return {
      status: JSON.parse(readFileSync(join(distDir, 'data', 'status.json'), 'utf8')),
      history: JSON.parse(readFileSync(join(distDir, 'data', 'history.json'), 'utf8')),
    };
  } catch {
    console.warn(
      'prerender: sem status.json/history.json em dist/data; feed e selos ficam de fora'
    );
    return undefined;
  }
}

/**
 * O arquivo de ocorrências (incidents.json), para os RSS delas. Quando falta, o
 * entry-server avisa e monta as ocorrências do histórico.
 */
function incidentsFile() {
  try {
    return JSON.parse(readFileSync(join(distDir, 'data', 'incidents.json'), 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Os relatórios mensais (monthly-reports.json). Ficam à parte do status e do
 * histórico: o arquivo só existe depois do primeiro mês fechado, e a falta
 * dele não tira o feed nem os selos.
 */
function monthlyReports() {
  try {
    return JSON.parse(readFileSync(join(distDir, 'data', 'monthly-reports.json'), 'utf8'));
  } catch {
    console.warn('prerender: sem monthly-reports.json em dist/data; relatórios ficam de fora');
    return undefined;
  }
}

/**
 * A medição da NFS-e Nacional (nfse.json), para as quedas dela no feed geral e
 * no nfse-nacional/feed.xml. Sem o arquivo, os dois feeds saem sem elas.
 */
function nfseFile() {
  try {
    return JSON.parse(readFileSync(join(distDir, 'data', 'nfse.json'), 'utf8'));
  } catch {
    console.warn('prerender: sem nfse.json em dist/data; feed da NFS-e fica de fora');
    return undefined;
  }
}

/** O feed de notícias (news.json), para os RSS por assunto. Sem ele, saem só os de falhas. */
function newsFile() {
  try {
    return JSON.parse(readFileSync(join(distDir, 'data', 'news.json'), 'utf8'));
  } catch {
    console.warn('prerender: sem news.json em dist/data; o RSS das publicações fica de fora');
    return undefined;
  }
}

/** O manifesto do vite build, para os modulepreload de cada página. */
function viteManifest() {
  const path = join(distDir, '.vite', 'manifest.json');
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    console.warn('prerender: sem dist/.vite/manifest.json; páginas sem modulepreload');
    return undefined;
  } finally {
    // O manifesto é só do build; não vai para o site.
    rmSync(join(distDir, '.vite'), { recursive: true, force: true });
  }
}

const lastmod = contentLastModified();
const manifest = viteManifest();
const data = collectedData();
const incidents = incidentsFile();
const reports = monthlyReports();
const nfse = nfseFile();
const news = newsFile();
let files;
try {
  const { prerender } = await import(pathToFileURL(join(ssrDir, 'entry-server.js')).href);
  files = prerender({
    template: readFileSync(join(distDir, 'index.html'), 'utf8'),
    siteUrl: process.env.SITE_URL,
    lastmod,
    verification: {
      google: process.env.GOOGLE_SITE_VERIFICATION,
      bing: process.env.BING_SITE_VERIFICATION,
    },
    apiBaseUrl: process.env.VITE_API_BASE_URL,
    data,
    incidents,
    reports,
    nfse,
    news,
    manifest,
  });
} finally {
  // O bundle SSR só existe para este passo; não fica para trás nem se ele falhar.
  rmSync(ssrDir, { recursive: true, force: true });
}

for (const file of files) {
  const target = join(distDir, file.path);
  mkdirSync(dirname(target), { recursive: true });
  // O arquivo de verificação do Google também é .html, mas é uma linha só, sem página.
  const isPage = /^<!doctype html/i.test(file.content);
  writeFileSync(
    target,
    isPage ? withContentSecurityPolicy(file.content, process.env.VITE_API_BASE_URL) : file.content
  );
}

// llms.txt e llms-full.txt saem das páginas que acabaram de ser gravadas.
// O repositório vem do Actions (GITHUB_REPOSITORY); fora dele, o oficial.
const repoUrl = process.env.GITHUB_REPOSITORY
  ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}`
  : 'https://github.com/felipesauer/monitor-sefaz';
const llmsFiles = buildLlmsFiles({ distDir, repoDir: join(webDir, '..', '..'), repoUrl });
for (const file of llmsFiles) writeFileSync(join(distDir, file.path), file.content);

console.log(`prerender: ${files.length + llmsFiles.length} arquivos em dist/ (lastmod ${lastmod})`);
