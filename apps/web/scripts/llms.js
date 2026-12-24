/**
 * llms.txt e llms-full.txt do site (https://llmstxt.org/).
 *
 * Os dois saem do que o build já produziu, sem lista mantida à mão: as páginas
 * vêm do sitemap.xml e dos metadados de cada HTML pré-renderizado, os pacotes
 * vêm dos package.json de packages/ e a documentação vem dos READMEs. Página,
 * pacote ou README novo entra sozinho no próximo deploy.
 *
 * - llms.txt: o índice, com título, resumo e um link por página, dado e pacote.
 * - llms-full.txt: o mesmo resumo seguido do texto dos READMEs, para quem quer
 *   ler a documentação inteira numa requisição só.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Desfaz as entidades HTML que o renderToString do React escreve. */
export function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const hex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Título e descrição de uma página pré-renderizada. */
export function pageMeta(html) {
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  return {
    title: title === undefined ? undefined : decodeEntities(title).trim(),
    description: description === undefined ? undefined : decodeEntities(description).trim(),
  };
}

/** As URLs do sitemap.xml, na ordem em que aparecem. */
export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeEntities(m[1]).trim());
}

/** Uma linha da lista de arquivos do llms.txt: `- [nome](url): notas`. */
function link({ title, url, description }) {
  // Colchetes no título fechariam o link antes da hora.
  const name = title.replace(/[[\]]/g, '');
  return description ? `- [${name}](${url}): ${description}` : `- [${name}](${url})`;
}

const UF_PAGE = /\/sefaz-[a-z]{2}\/$/;

/**
 * O llms.txt. `pages` traz a home primeiro (o resumo sai dela); as páginas
 * das UFs vão numa seção própria, para as abas do site não se perderem entre
 * as 27.
 */
export function renderLlmsTxt({ name, siteUrl, repoUrl, pages, data, packages, docs }) {
  const [home, ...rest] = pages;
  const tabs = rest.filter((page) => !UF_PAGE.test(page.url));
  const ufs = rest.filter((page) => UF_PAGE.test(page.url));
  const lines = [`# ${name}`, ''];
  if (home?.description) lines.push(`> ${home.description}`, '');
  lines.push(`Site: ${siteUrl}`, `Código-fonte: ${repoUrl} (licença MIT)`, '');
  const section = (title, entries) => {
    if (entries.length === 0) return;
    lines.push(`## ${title}`, '', ...entries.map(link), '');
  };
  section('Páginas', home ? [home, ...tabs] : tabs);
  section('Status por estado', ufs);
  section('Dados abertos e API', data);
  section('Pacotes npm', packages);
  section('Documentação', docs);
  return lines.join('\n');
}

/** O llms-full.txt: o cabeçalho do llms.txt e o texto de cada documento. */
export function renderLlmsFullTxt({ name, siteUrl, repoUrl, summary, documents }) {
  const lines = [`# ${name}`, ''];
  if (summary) lines.push(`> ${summary}`, '');
  lines.push(`Site: ${siteUrl}`, `Código-fonte: ${repoUrl} (licença MIT)`, '');
  for (const doc of documents) {
    lines.push('---', '', `Fonte: ${doc.url}`, '', doc.content.trim(), '');
  }
  return lines.join('\n');
}

/** Os dados publicados com o site, só os que este build gerou. */
const DATA_FILES = [
  {
    path: 'openapi.json',
    title: 'OpenAPI',
    description:
      'Especificação da API pública do monitor (status, resumo, histórico, selos e servidor MCP).',
  },
  {
    path: 'data/status.json',
    title: 'status.json',
    description: 'Status atual de cada webservice, por UF e documento, da última coleta.',
  },
  {
    path: 'data/history.json',
    title: 'history.json',
    description: 'Histórico dos últimos 7 dias de cada serviço, com o tempo de resposta.',
  },
  {
    path: 'feed.xml',
    title: 'Feed de ocorrências',
    description: 'Feed RSS com as quedas e as voltas dos webservices.',
  },
];

/**
 * Monta e devolve os dois arquivos, lendo o dist/ já pré-renderizado e o
 * repositório. Os caminhos saem relativos a dist/, como os do prerender. A
 * URL do site é a primeira do sitemap, a home, já com a barra final que o
 * prerender garante.
 */
export function buildLlmsFiles({ distDir, repoDir, repoUrl }) {
  const name = 'Monitor SEFAZ';
  const urls = sitemapUrls(readFileSync(join(distDir, 'sitemap.xml'), 'utf8'));
  const siteUrl = urls[0];
  if (siteUrl === undefined) return [];
  const pages = urls.flatMap((url) => {
    const relative = url.startsWith(siteUrl) ? url.slice(siteUrl.length) : undefined;
    if (relative === undefined) return [];
    const file = join(distDir, relative, 'index.html');
    if (!existsSync(file)) return [];
    const meta = pageMeta(readFileSync(file, 'utf8'));
    return [{ url, title: meta.title ?? url, description: meta.description }];
  });

  const data = DATA_FILES.filter((entry) => existsSync(join(distDir, entry.path))).map((entry) => ({
    ...entry,
    url: `${siteUrl}${entry.path}`,
  }));

  const packagesDir = join(repoDir, 'packages');
  const packageDirs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const packages = [];
  const documents = [];
  const readme = join(repoDir, 'README.md');
  if (existsSync(readme)) {
    documents.push({ url: `${repoUrl}#readme`, content: readFileSync(readme, 'utf8') });
  }
  for (const dir of packageDirs) {
    const manifestPath = join(packagesDir, dir, 'package.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.private) continue;
    packages.push({
      title: manifest.name,
      url: `https://www.npmjs.com/package/${manifest.name}`,
      description: manifest.description,
    });
    const packageReadme = join(packagesDir, dir, 'README.md');
    if (existsSync(packageReadme)) {
      documents.push({
        url: `${repoUrl}/tree/main/packages/${dir}#readme`,
        content: readFileSync(packageReadme, 'utf8'),
      });
    }
  }

  const docs = [
    {
      title: 'Documentação completa',
      url: `${siteUrl}llms-full.txt`,
      description: 'O texto do README e dos READMEs de cada pacote num arquivo só.',
    },
    { title: 'README', url: `${repoUrl}#readme` },
    { title: 'Como contribuir', url: `${repoUrl}/blob/main/CONTRIBUTING.md` },
  ];

  return [
    {
      path: 'llms.txt',
      content: renderLlmsTxt({ name, siteUrl, repoUrl, pages, data, packages, docs }),
    },
    {
      path: 'llms-full.txt',
      content: renderLlmsFullTxt({
        name,
        siteUrl,
        repoUrl,
        summary: pages[0]?.description,
        documents,
      }),
    },
  ];
}
