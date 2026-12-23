import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';

/**
 * As páginas do site: o painel com todas as UFs, a aba de contingência, a aba
 * de notícias, o arquivo de ocorrências, o ranking de disponibilidade, a aba
 * de integrações, a NFS-e Nacional, o BP-e, a agenda de mudanças, os relatórios mensais (o índice e uma
 * página fixa por mês), uma página por ambiente virtual que autoriza por vários
 * estados (SVRS, SVAN e SVSP) e uma página por UF. As páginas dos meses não estão em
 * `ALL_PAGES`: dependem dos dados, e o pré-render as acrescenta. A do registro de uma
 * ocorrência também não: é uma casca só, que lê do `#` qual ocorrência mostrar
 * (`incidentRecord.ts`), e fica fora da busca e do sitemap.
 */
export type Page =
  | { kind: 'home' }
  | { kind: 'contingency' }
  | { kind: 'news' }
  | { kind: 'ranking' }
  | { kind: 'incidents' }
  | { kind: 'incident' }
  | { kind: 'integrations' }
  | { kind: 'nfse' }
  | { kind: 'bpe' }
  | { kind: 'agenda' }
  | { kind: 'reports' }
  | { kind: 'report'; month: string }
  | { kind: 'authorizer'; code: VirtualAuthorizer }
  | { kind: 'uf'; uf: UF };

/**
 * Os ambientes virtuais que autorizam documentos de vários estados ao mesmo
 * tempo: quando um deles cai, todos os estados que ele atende caem juntos.
 */
export const VIRTUAL_AUTHORIZERS = ['SVRS', 'SVAN', 'SVSP'] as const;
export type VirtualAuthorizer = (typeof VIRTUAL_AUTHORIZERS)[number];

/** A página de um ambiente virtual: "svrs/". */
export function authorizerPage(code: VirtualAuthorizer): Page {
  return { kind: 'authorizer', code };
}

/** O código é de um ambiente virtual com página própria. */
export function isVirtualAuthorizer(code: string): code is VirtualAuthorizer {
  return (VIRTUAL_AUTHORIZERS as readonly string[]).includes(code);
}

export const HOME: Page = { kind: 'home' };
export const CONTINGENCY: Page = { kind: 'contingency' };
export const NEWS: Page = { kind: 'news' };
export const RANKING: Page = { kind: 'ranking' };
export const INCIDENTS: Page = { kind: 'incidents' };
export const INCIDENT: Page = { kind: 'incident' };
export const INTEGRATIONS: Page = { kind: 'integrations' };
export const NFSE: Page = { kind: 'nfse' };
export const BPE: Page = { kind: 'bpe' };
export const AGENDA: Page = { kind: 'agenda' };
export const REPORTS: Page = { kind: 'reports' };

/** Página fixa do relatório de um mês (`AAAA-MM`). */
export function reportPage(month: string): Page {
  return { kind: 'report', month };
}

/** Mês `AAAA-MM` válido (de 2000 a 2099, mês de 01 a 12). */
export function isReportMonth(month: string): boolean {
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
}

/** Slug das abas fixas: é ao mesmo tempo o caminho e o `data-page`. */
const TAB_SLUG = {
  contingency: 'contingencia',
  news: 'noticias',
  ranking: 'disponibilidade',
  incidents: 'ocorrencias',
  incident: 'ocorrencia',
  integrations: 'integracoes',
  nfse: 'nfse-nacional',
  bpe: 'bpe',
  agenda: 'agenda',
  reports: 'relatorios',
} as const;

export const ALL_PAGES: readonly Page[] = [
  HOME,
  CONTINGENCY,
  NEWS,
  RANKING,
  INCIDENTS,
  INTEGRATIONS,
  NFSE,
  BPE,
  AGENDA,
  REPORTS,
  ...VIRTUAL_AUTHORIZERS.map(authorizerPage),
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
    case 'report':
      return `${TAB_SLUG.reports}/${page.month}/`;
    case 'authorizer':
      return `${page.code.toLowerCase()}/`;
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
    case 'report':
      return `relatorio-${page.month}`;
    case 'authorizer':
      return page.code.toLowerCase();
    default:
      return TAB_SLUG[page.kind];
  }
}

function tabFromSlug(slug: string): Page | null {
  if (slug === TAB_SLUG.contingency) return CONTINGENCY;
  if (slug === TAB_SLUG.news) return NEWS;
  if (slug === TAB_SLUG.ranking) return RANKING;
  if (slug === TAB_SLUG.incidents) return INCIDENTS;
  if (slug === TAB_SLUG.incident) return INCIDENT;
  if (slug === TAB_SLUG.integrations) return INTEGRATIONS;
  if (slug === TAB_SLUG.nfse) return NFSE;
  if (slug === TAB_SLUG.bpe) return BPE;
  if (slug === TAB_SLUG.agenda) return AGENDA;
  if (slug === TAB_SLUG.reports) return REPORTS;
  const code = slug.toUpperCase();
  if (slug === slug.toLowerCase() && isVirtualAuthorizer(code)) return authorizerPage(code);
  return null;
}

function ufFromSlug(slug: string): UF | null {
  const code = /^sefaz-([a-z]{2})$/.exec(slug)?.[1]?.toUpperCase();
  return code && (ALL_UFS as readonly string[]).includes(code) ? (code as UF) : null;
}

/** "relatorios/2026-11" → a página do mês; qualquer outra coisa, `null`. */
function reportFromSlug(slug: string): Page | null {
  const month = /^relatorios\/(\d{4}-\d{2})$/.exec(slug)?.[1];
  return month && isReportMonth(month) ? reportPage(month) : null;
}

export function pageFromId(id: string): Page | null {
  if (id === 'home') return HOME;
  const month = /^relatorio-(\d{4}-\d{2})$/.exec(id)?.[1];
  if (month) return isReportMonth(month) ? reportPage(month) : null;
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
  const report = /^(relatorios\/[0-9-]+)\/(index\.html)?$/.exec(rest);
  if (report) return reportFromSlug(report[1]!);
  const m = /^([a-z0-9-]+)\/(index\.html)?$/.exec(rest);
  if (!m) return null;
  return tabFromSlug(m[1]!) ?? (ufFromSlug(m[1]!) ? { kind: 'uf', uf: ufFromSlug(m[1]!)! } : null);
}

/** Página a partir do caminho da URL, para o `vite dev`, que não pré-renderiza. */
export function pageFromPath(pathname: string, base: string): Page {
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.slice(1);
  const slug = rest.replace(/\/(index\.html)?$/, '');
  const report = reportFromSlug(slug);
  if (report) return report;
  const tab = tabFromSlug(slug);
  if (tab) return tab;
  const uf = ufFromSlug(slug);
  return uf ? { kind: 'uf', uf } : HOME;
}
