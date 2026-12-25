import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App.js';
import { StaticPageView } from './staticPageView.js';
import { PAGE_MODULES } from './pageModules.js';
import { ALL_PAGES, INCIDENT, pagePath, reportPage, type Page } from './lib/pages.js';
import {
  googleVerificationFile,
  pageMeta,
  renderHead,
  resolveSiteUrl,
  type SiteVerification,
} from './lib/seo.js';
import { renderRobots, renderSitemap } from './lib/sitemap.js';
import { renderBadges, renderNfseBadge } from './lib/badges.js';
import { recordedArchive } from './lib/incidentArchive.js';
import { feedPath, NFSE_FEED_PATH, renderIncidentFeed, renderNfseFeed } from './lib/feed.js';
import {
  emptyIncidentArchive,
  incidentArchiveSchema,
  monthlyReportsFileSchema,
  newsFileSchema,
  nfseFileSchema,
  seedIncidentsFromHistory,
  type HistoryFileDTO,
  type IncidentArchiveDTO,
  type MonthlyReportsFileDTO,
  type NewsItemDTO,
  type NfseFileDTO,
  type StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { renderAgendaCalendar } from './lib/agendaCalendar.js';
import { AGENDA_CALENDAR_PATH } from './lib/feedPaths.js';
import { renderTopicFeeds } from './lib/topicFeeds.js';
import { REPORTS_FEED_PATH, REPORTS_SEED_ID, renderReportsFeed } from './lib/reports.js';
import { ALL_UFS } from '@monitor-sefaz/catalog';
import { renderOpenApi } from './lib/openapi.js';
import { EMBED_PATH, renderEmbed } from './lib/embed.js';
import { NOT_FOUND_PATH, renderNotFound } from './lib/notFound.js';

/**
 * Entrada do pré-render, compilada pelo build SSR (`vite build --ssr`).
 *
 * Recebe o index.html do build do cliente e devolve os arquivos do site com o
 * HTML de cada página já renderizado, para que buscador e leitor sem JS
 * recebam o conteúdo: no navegador, o React só hidrata o que chegou. O status
 * ao vivo continua vindo por fetch depois da hidratação. A E/S (ler o template,
 * gravar em dist/) fica em scripts/prerender.js; aqui é só transformação.
 */

export interface PrerenderOptions {
  /** index.html gerado pelo `vite build`, com os marcadores abaixo. */
  template: string;
  /** URL pública do site (SITE_URL); sem ela, a do deploy oficial. */
  siteUrl?: string;
  /** Data da última mudança do conteúdo das páginas (lastmod do sitemap). */
  lastmod: string;
  /** Códigos do Search Console e do Bing Webmaster, se configurados. */
  verification?: SiteVerification;
  /** URL do Worker (VITE_API_BASE_URL), para o `servers` do openapi.json. */
  apiBaseUrl?: string;
  /**
   * Dados da coleta deste build. Com eles saem o feed RSS das ocorrências e os
   * JSONs dos selos; sem eles (build sem dados), só as páginas.
   */
  data?: { status: StatusSnapshotDTO; history: HistoryFileDTO };
  /**
   * O arquivo de ocorrências (`incidents.json`), de onde saem os RSS delas. Sem ele, elas
   * saem do histórico de `data`, com um aviso no log.
   */
  incidents?: unknown;
  /**
   * Os relatórios mensais gravados pela coleta (`monthly-reports.json`). Com
   * eles sai uma página fixa por mês, já com o conteúdo no HTML, e o feed dos
   * relatórios. Ficam à parte de `data` porque o arquivo só existe depois do
   * primeiro mês fechado.
   */
  reports?: unknown;
  /**
   * A medição da NFS-e Nacional (`nfse.json`). Com ela, as quedas da NFS-e
   * entram no feed geral e saem no feed próprio, `nfse-nacional/feed.xml`.
   */
  nfse?: unknown;
  /** O feed de notícias (`news.json`), para os RSS por assunto (`topicFeeds.ts`). */
  news?: unknown;
  /**
   * O manifesto do `vite build` (`.vite/manifest.json`). Com ele, cada página
   * pede com `<link rel="modulepreload">` o código dela, que o navegador baixa
   * junto com o arquivo principal em vez de esperar ele rodar.
   */
  manifest?: ViteManifest;
}

/** O que o pré-render usa do manifesto do Vite. */
export type ViteManifest = Record<string, { file: string; imports?: string[] }>;

/** Os arquivos que o módulo de uma página precisa, na ordem de carga. */
export function pagePreloads(manifest: ViteManifest | undefined, page: Page): string[] {
  if (!manifest) return [];
  const files: string[] = [];
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const entry = manifest[key];
    if (!entry) return;
    for (const dep of entry.imports ?? []) visit(dep);
    files.push(entry.file);
  };
  visit(PAGE_MODULES[page.kind]);
  return files;
}

function preloadTags(files: string[], base: string): string {
  return files.map((f) => `<link rel="modulepreload" crossorigin href="${base}${f}" />`).join('');
}

export interface PrerenderedFile {
  /** Caminho relativo a dist/. */
  path: string;
  content: string;
}

const HEAD_START = '<!--app-head-->';
const HEAD_END = '<!--/app-head-->';
const BODY_SLOT = '<!--app-html-->';

/**
 * Os relatórios dentro de um `<script type="application/json">`. Com `<`
 * escapado, nenhum texto do JSON fecha a tag antes da hora.
 */
function reportsSeed(reports: MonthlyReportsFileDTO): string {
  const json = JSON.stringify(reports).replace(/</g, '\\u003c');
  return `<script type="application/json" id="${REPORTS_SEED_ID}">${json}</script>`;
}

function isReportPage(page: Page): boolean {
  return page.kind === 'reports' || page.kind === 'report';
}

function renderApp(page: Page, reports?: MonthlyReportsFileDTO): string {
  // Um QueryClient por render: nada do cache de uma página vaza para outra.
  const queryClient = new QueryClient();
  // As páginas de relatório saem com o conteúdo: o mês não muda depois de gravado.
  if (reports && isReportPage(page)) queryClient.setQueryData(['monthly-reports'], reports);
  return renderToString(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App page={page} View={StaticPageView} />
      </QueryClientProvider>
    </StrictMode>
  );
}

/** O caminho-base dos assets, lido do script principal do index.html. */
function assetBase(template: string): string {
  const m = /<script[^>]*type="module"[^>]*src="([^"]*?)assets\//.exec(template);
  return m?.[1] ?? '/';
}

/** Os assets que o index.html já carrega (script principal e modulepreloads). */
function entryAssets(template: string): string[] {
  return [...template.matchAll(/(?:src|href)="[^"]*?(assets\/[^"]+\.js)"/g)].map((m) => m[1]!);
}

function fillTemplate(template: string, head: string, body: string): string {
  const start = template.indexOf(HEAD_START);
  const end = template.indexOf(HEAD_END);
  if (start === -1 || end < start || !template.includes(BODY_SLOT)) {
    throw new Error(
      `index.html sem os marcadores do prerender (${HEAD_START}…${HEAD_END} e ${BODY_SLOT})`
    );
  }
  const withHead = template.slice(0, start) + head + template.slice(end + HEAD_END.length);
  // Substituição por função: com string, um "$&" no HTML viraria o próprio marcador.
  return withHead.replace(BODY_SLOT, () => body);
}

export function prerender({
  template,
  siteUrl: rawSiteUrl,
  lastmod,
  verification,
  apiBaseUrl,
  data,
  incidents: rawIncidents,
  reports: rawReports,
  nfse: rawNfse,
  news: rawNews,
  manifest,
}: PrerenderOptions): PrerenderedFile[] {
  const siteUrl = resolveSiteUrl(rawSiteUrl);
  const base = assetBase(template);
  // O arquivo principal já vem no index.html; os da página entram depois dele.
  const entryFiles = new Set(entryAssets(template));
  const reports = parseReports(rawReports);
  const nfse = parseNfse(rawNfse);
  const news = parseNews(rawNews);
  const now = data ? Date.parse(data.status.generatedAt) : 0;
  const incidents = data ? incidentArchive(rawIncidents, data) : emptyIncidentArchive();
  const allPages = [...ALL_PAGES, ...(reports?.months ?? []).map((r) => reportPage(r.month))];
  // A página do registro existe no site, mas não no sitemap (é noindex).
  const pages = [...allPages, INCIDENT].map((page) => ({
    path: `${pagePath(page)}index.html`,
    content: fillTemplate(
      template,
      renderHead(pageMeta(page, siteUrl, lastmod), siteUrl, verification) +
        preloadTags(
          pagePreloads(manifest, page).filter((f) => !entryFiles.has(f)),
          base
        ) +
        (reports && isReportPage(page) ? reportsSeed(reports) : ''),
      renderApp(page, reports)
    ),
  }));
  const urls = allPages.map((page) => `${siteUrl}${pagePath(page)}`);
  // Método "Arquivo HTML" do Search Console: o arquivo na raiz da propriedade,
  // com a linha exata que o Google procura.
  const googleFile = googleVerificationFile(verification?.google);
  return [
    ...pages,
    { path: 'sitemap.xml', content: renderSitemap(urls, lastmod) },
    { path: 'robots.txt', content: renderRobots(siteUrl) },
    { path: 'openapi.json', content: renderOpenApi(apiBaseUrl, siteUrl) },
    { path: EMBED_PATH, content: renderEmbed(siteUrl) },
    { path: NOT_FOUND_PATH, content: renderNotFound(base) },
    ...(googleFile
      ? [{ path: googleFile, content: `google-site-verification: ${googleFile}` }]
      : []),
    ...(data
      ? [
          {
            path: feedPath(),
            content: renderIncidentFeed(incidents, now, siteUrl, undefined, reports, nfse),
          },
          ...ALL_UFS.map((uf) => ({
            path: feedPath(uf),
            content: renderIncidentFeed(incidents, now, siteUrl, uf),
          })),
          ...renderTopicFeeds(incidents, now, news, siteUrl),
          {
            path: AGENDA_CALENDAR_PATH,
            content: renderAgendaCalendar(news, now, siteUrl),
          },
          ...renderBadges(data.status),
        ]
      : []),
    ...(reports ? [{ path: REPORTS_FEED_PATH, content: renderReportsFeed(reports, siteUrl) }] : []),
    ...(nfse
      ? [{ path: NFSE_FEED_PATH, content: renderNfseFeed(nfse, siteUrl) }, renderNfseBadge(nfse)]
      : []),
  ];
}

/**
 * O arquivo de ocorrências lido do disco. Sem ele (ou inválido), o mesmo arquivo é montado
 * do history.json, como a coleta faz na primeira vez: um RSS vazio diria que nada caiu, e
 * tirá-lo do ar calaria quem depende dele.
 */
function incidentArchive(
  raw: unknown,
  { status, history }: { status: StatusSnapshotDTO; history: HistoryFileDTO }
): IncidentArchiveDTO {
  const archive = recordedArchive(incidentArchiveSchema.safeParse(raw).data);
  if (archive) return archive;
  console.warn(
    `prerender: incidents.json ${raw === undefined ? 'ausente' : 'inválido'}; RSS das ocorrências sai do history.json, com horários na precisão de uma hora`
  );
  const authorizer = new Map(status.services.map((s) => [s.id, s.authorizer]));
  return seedIncidentsFromHistory(emptyIncidentArchive(), history, (id) => authorizer.get(id));
}

/** A medição da NFS-e lida do disco, validada; inválida, fica de fora (com aviso). */
function parseNfse(raw: unknown): NfseFileDTO | undefined {
  if (raw === undefined) return undefined;
  const parsed = nfseFileSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  console.warn('prerender: nfse.json inválido; feed da NFS-e fica de fora');
  return undefined;
}

/** As publicações lidas do disco, validadas; inválidas, ficam de fora (com aviso). */
function parseNews(raw: unknown): NewsItemDTO[] {
  if (raw === undefined) return [];
  const parsed = newsFileSchema.safeParse(raw);
  if (parsed.success) return parsed.data.items;
  console.warn('prerender: news.json inválido; o RSS das publicações fica de fora');
  return [];
}

/** Os relatórios lidos do disco, validados; inválidos, ficam de fora (com aviso). */
function parseReports(raw: unknown): MonthlyReportsFileDTO | undefined {
  if (raw === undefined) return undefined;
  const parsed = monthlyReportsFileSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  console.warn('prerender: monthly-reports.json inválido; relatórios ficam de fora');
  return undefined;
}
