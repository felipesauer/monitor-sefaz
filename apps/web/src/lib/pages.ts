import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';

/**
 * As páginas do site: o painel com todas as UFs, a aba de contingência, a aba
 * de notícias, o arquivo de ocorrências, o ranking de disponibilidade, a aba
 * de integrações, a NFS-e Nacional e uma página por UF.
 */
export type Page =
  | { kind: 'home' }
  | { kind: 'contingency' }
  | { kind: 'news' }
  | { kind: 'ranking' }
  | { kind: 'incidents' }
  | { kind: 'integrations' }
  | { kind: 'nfse' }
  | { kind: 'uf'; uf: UF };

export const HOME: Page = { kind: 'home' };
export const CONTINGENCY: Page = { kind: 'contingency' };
export const NEWS: Page = { kind: 'news' };
export const RANKING: Page = { kind: 'ranking' };
export const INCIDENTS: Page = { kind: 'incidents' };
export const INTEGRATIONS: Page = { kind: 'integrations' };
export const NFSE: Page = { kind: 'nfse' };

/** Slug das abas fixas: é ao mesmo tempo o caminho e o `data-page`. */
const TAB_SLUG = {
  contingency: 'contingencia',
  news: 'noticias',
  ranking: 'disponibilidade',
  incidents: 'ocorrencias',
  integrations: 'integracoes',
  nfse: 'nfse-nacional',
} as const;

export const ALL_PAGES: readonly Page[] = [
  HOME,
  CONTINGENCY,
  NEWS,
  RANKING,
  INCIDENTS,
  INTEGRATIONS,
  NFSE,
  ...ALL_UFS.map((uf): Page => ({ kind: 'uf', uf })),
];

/**
 * Slug da página da UF: "sefaz-sp". O prefixo casa com o jeito como se busca
 * ("sefaz sp fora do ar") e evita um segmento de duas letras, que colidiria
 * com códigos de idioma (/es/, /ro/, /pa/, /ms/…) e pareceria uma versão
 * traduzida do site.
 */
export function ufSlug(uf: UF): string {
  return `sefaz-${uf.toLowerCase()}`;
}

/** Caminho da página a partir da raiz do site: "", "contingencia/" ou "sefaz-sp/". */
export function pagePath(page: Page): string {
  switch (page.kind) {
    case 'home':
      return '';
    case 'uf':
      return `${ufSlug(page.uf)}/`;
    default:
      return `${TAB_SLUG[page.kind]}/`;
  }
}

/** Link interno, já com o base path do build ("/monitor-sefaz/sefaz-sp/"). */
export function pageHref(page: Page): string {
  return `${import.meta.env.BASE_URL}${pagePath(page)}`;
}

/**
 * Identificador que o HTML pré-renderizado carrega em `data-page`, para o
 * cliente hidratar exatamente a página que o servidor renderizou.
 */
export function pageId(page: Page): string {
  switch (page.kind) {
    case 'home':
      return 'home';
    case 'uf':
      return ufSlug(page.uf);
    default:
      return TAB_SLUG[page.kind];
  }
}

function tabFromSlug(slug: string): Page | null {
  if (slug === TAB_SLUG.contingency) return CONTINGENCY;
  if (slug === TAB_SLUG.news) return NEWS;
  if (slug === TAB_SLUG.ranking) return RANKING;
  if (slug === TAB_SLUG.incidents) return INCIDENTS;
  if (slug === TAB_SLUG.integrations) return INTEGRATIONS;
  if (slug === TAB_SLUG.nfse) return NFSE;
  return null;
}

function ufFromSlug(slug: string): UF | null {
  const code = /^sefaz-([a-z]{2})$/.exec(slug)?.[1]?.toUpperCase();
  return code && (ALL_UFS as readonly string[]).includes(code) ? (code as UF) : null;
}

export function pageFromId(id: string): Page | null {
  if (id === 'home') return HOME;
  const tab = tabFromSlug(id);
  if (tab) return tab;
  const uf = ufFromSlug(id);
  return uf ? { kind: 'uf', uf } : null;
}

/**
 * Página a partir do caminho da URL, só quando o caminho é de fato uma página
 * do site: "/monitor-sefaz/sefaz-mt/" ou ".../index.html". Arquivos (feed,
 * JSON, embed.html) e caminhos fora do base path dão `null`. É o que decide se
 * um clique num link troca a página por dentro ou deixa o navegador abrir.
 */
export function pageFromKnownPath(pathname: string, base: string): Page | null {
  if (!pathname.startsWith(base)) return null;
  const rest = pathname.slice(base.length);
  if (rest === '' || rest === 'index.html') return HOME;
  const m = /^([a-z0-9-]+)\/(index\.html)?$/.exec(rest);
  if (!m) return null;
  return tabFromSlug(m[1]!) ?? (ufFromSlug(m[1]!) ? { kind: 'uf', uf: ufFromSlug(m[1]!)! } : null);
}

/** Página a partir do caminho da URL, para o `vite dev`, que não pré-renderiza. */
export function pageFromPath(pathname: string, base: string): Page {
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.slice(1);
  const slug = rest.replace(/\/(index\.html)?$/, '');
  const tab = tabFromSlug(slug);
  if (tab) return tab;
  const uf = ufFromSlug(slug);
  return uf ? { kind: 'uf', uf } : HOME;
}
