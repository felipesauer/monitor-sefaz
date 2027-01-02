import { parseSvrsPublications, parseTechnicalNotes } from '@monitor-sefaz/core';
import { DocumentType } from '@monitor-sefaz/catalog';
import { actYear, type NewsCategory } from '@monitor-sefaz/contracts';
import { actDate } from './actContent.js';
import { CGIBS_NEWS, cgibsNewsDate, parseCgibsNews } from './cgibs.js';
import { dateNoticeSources } from './dateNotices.js';
import { govBrMonthUrl, parseGovBrListing } from './govBrListing.js';
import { isAboutDfe, type NewsCandidate } from './news.js';

/** Uma publicação como a fonte a entrega, antes de virar candidata do feed. */
export interface SourceEntry {
  readonly title: string;
  readonly link: string | null;
  readonly publishedAt: string | null;
  /** Texto extra para o filtro de relevância (o resumo do RSS). */
  readonly summary?: string;
}

/** Uma fonte do feed de notícias: onde buscar, como ler e o que aproveitar. */
export interface NewsSource {
  /** Rótulo para logs. */
  readonly name: string;
  /** Nome da fonte exibido no site. */
  readonly label: string;
  readonly category: NewsCategory;
  readonly url: string;
  readonly parse: (body: string) => SourceEntry[];
  /**
   * Quantas publicações do topo da lista aproveitar. As listas dos portais trazem
   * todo o histórico (centenas de itens, da mais recente para a mais antiga);
   * o feed só quer o que é recente.
   */
  readonly take: number;
  /** Documentos de toda publicação da fonte (o portal do BP-e só fala do BP-e). */
  readonly documents?: readonly DocumentType[];
  /** Filtro de relevância, para fontes que falam de outros assuntos. */
  readonly relevant?: (entry: SourceEntry) => boolean;
  /**
   * Recorte da página aplicado antes do `take`, quando a fonte é uma lista maior
   * do que o que interessa (os avisos do CT-e que citam o BP-e). Fica fora do
   * `parse` para uma página reconhecida, mas sem nada do recorte, não virar o
   * erro de "formato mudou".
   */
  readonly only?: (entry: SourceEntry) => boolean;
  /**
   * Ordem da lista antes de pegar o topo, para fontes que não listam da mais
   * recente para a mais antiga.
   */
  readonly order?: (a: SourceEntry, b: SourceEntry) => number;
  /**
   * Lê a data na página da publicação, para a lista que não a traz. Só as que passaram no
   * filtro são abertas, e só no site da própria fonte.
   */
  readonly pageDate?: (html: string) => string | null;
  /**
   * A página pode vir sem nenhuma publicação sem que isso seja erro. Vale para a
   * listagem do mês corrente do gov.br: no começo do mês, antes da primeira notícia,
   * o endereço do mês ainda não existe. Quem vigia o formato é a fonte do mês anterior,
   * que lê a mesma listagem e nunca vem vazia.
   */
  readonly mayBeEmpty?: boolean;
}

/**
 * Do ato mais novo para o mais velho, pelo "número/ano" do título: a lista de
 * Ajustes SINIEF do portal não vem em ordem de data, e o topo dela trazia atos
 * de 2018 a 2020 como se fossem novidade.
 */
export function newestActFirst(a: SourceEntry, b: SourceEntry): number {
  const key = (entry: SourceEntry): number => {
    const year = actYear(entry) ?? 0;
    const number = Number(/(?<![\d/])(\d{1,3})\/(?:\d{4}|\d{2})\b/.exec(entry.title)?.[1] ?? 0);
    return year * 1000 + number;
  };
  return key(b) - key(a);
}

const NFE_PORTAL_LIST = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=';

export const SVRS_PORTAL = 'https://dfe-portal.svrs.rs.gov.br';
const BPE_PORTAL = `${SVRS_PORTAL}/Bpe`;
export const CTE_PORTAL = 'https://www.cte.fazenda.gov.br/portal/';

/** Os atos da reforma tributária que valem para todos os documentos, inclusive o BP-e. */
export const ACTS_LABEL = 'Receita Federal e CGIBS';
const CTE_NOTICES = `${SVRS_PORTAL}/Cte/Avisos`;

/**
 * Uma lista do portal oficial do BP-e no SVRS. Os avisos e as notícias dizem
 * quando cada NT entra em homologação e em produção, e quando a data muda.
 */
const bpePortal = (name: string, path: string, take: number, only?: RegExp): NewsSource => ({
  name,
  label: 'Portal do BP-e (SVRS)',
  category: 'news',
  url: `${BPE_PORTAL}/${path}`,
  parse: (html) => parseSvrsPublications(html, `${BPE_PORTAL}/${path}`),
  ...(only ? { only: (entry: SourceEntry) => only.test(entry.title) } : {}),
  take,
  documents: [DocumentType.BPe],
});

/**
 * Uma lista de atos conjuntos da Receita e do Comitê Gestor do IBS, no portal do
 * CT-e: as datas de obrigatoriedade e as regras de emissão. O título não diz de
 * quais documentos o ato trata; quem diz é o PDF (`actContent.ts`).
 */
const jointActs = (name: string, list: string): NewsSource => ({
  name,
  label: ACTS_LABEL,
  category: 'legislation',
  url: `${CTE_PORTAL}listaConteudo.aspx?tipoConteudo=${list}`,
  parse: (html) =>
    parseTechnicalNotes(html, CTE_PORTAL).map((act) => ({
      ...act,
      publishedAt: act.publishedAt ?? actDate(act.title),
    })),
  take: 10,
});

const RECEITA_NEWS = 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias';

/**
 * Notícias da Receita: a listagem do mês corrente (`monthsBack` 0) ou do
 * anterior (1, para a virada do mês), filtradas para o que trata de documento
 * fiscal eletrônico e da reforma tributária.
 */
const receitaNews = (name: string, monthsBack: number, now = new Date()): NewsSource => ({
  name,
  label: 'Receita Federal',
  category: 'news',
  url: govBrMonthUrl(RECEITA_NEWS, now, monthsBack),
  parse: parseGovBrListing,
  take: 30,
  relevant: isAboutDfe,
  mayBeEmpty: monthsBack === 0,
});

/**
 * As fontes buscadas a cada atualização do feed. As Notas Técnicas não estão
 * aqui: entram pelo `technical-notes.json` que a coleta de status já mantém.
 *
 * - Informes Técnicos e Ajustes SINIEF: listas do Portal da NF-e, no mesmo
 *   formato da lista de NTs (o parser é o mesmo do core). Os Ajustes SINIEF
 *   são os atos do CONFAZ que mudam os documentos fiscais eletrônicos.
 * - Receita Federal: a listagem de notícias do mês e do anterior (o `/RSS`
 *   da raiz devolve as páginas da estrutura do site, não as notícias),
 *   filtrada para documento fiscal eletrônico e reforma tributária.
 * - Ministério da Fazenda e Comitê Gestor do IBS: as notícias, com o mesmo
 *   filtro. São eles que anunciam acordo e mudança de calendário da reforma
 *   antes do ato sair (ex.: o adiamento de 19/12/2026, no CGIBS).
 * - Fora: o STF responde 403 a cliente automático, e o `in.gov.br` (DOU)
 *   redireciona toda busca para a página da Imprensa Nacional.
 * - Portal do BP-e no SVRS: avisos, notícias e pacotes de schemas do BP-e.
 * - Avisos do SVRS que mudam a data de uma NT, dos outros documentos (`dateNotices.ts`).
 */
export const NEWS_SOURCES: readonly NewsSource[] = [
  jointActs('atos-rfb-cgibs', 'tWGiMa+ohzI='),
  jointActs('atos-tecnicos-rfb-cgibs', 'JNuUDjaXUfg='),
  {
    name: 'nfe-informes-tecnicos',
    label: 'Portal da NF-e',
    category: 'technical-report',
    url: `${NFE_PORTAL_LIST}hXzemuyNHW4=`,
    parse: (html) => parseTechnicalNotes(html),
    take: 10,
  },
  {
    name: 'nfe-ajustes-sinief',
    label: 'Portal da NF-e',
    category: 'legislation',
    url: `${NFE_PORTAL_LIST}3GhDwJ/ZeSI=`,
    parse: (html) => parseTechnicalNotes(html),
    take: 10,
    order: newestActFirst,
  },
  receitaNews('receita-noticias', 0),
  receitaNews('receita-noticias-mes-anterior', 1),
  {
    // A raiz das notícias vem da mais nova para a mais antiga; a listagem do mês
    // da Fazenda, não (ela não ordena nem por data de modificação).
    name: 'fazenda-noticias',
    label: 'Ministério da Fazenda',
    category: 'news',
    url: 'https://www.gov.br/fazenda/pt-br/assuntos/noticias',
    parse: parseGovBrListing,
    take: 30,
    relevant: isAboutDfe,
  },
  {
    name: 'cgibs-noticias',
    label: 'Comitê Gestor do IBS',
    category: 'news',
    url: CGIBS_NEWS,
    parse: parseCgibsNews,
    take: 20,
    relevant: isAboutDfe,
    pageDate: cgibsNewsDate,
  },
  bpePortal('bpe-avisos', 'Avisos', 10),
  {
    // O SVRS anuncia aqui parada que também pega o BP-e, como a de 31/08/2025, que
    // não saiu na página do BP-e. A que sai nas duas entra uma vez, pelo título.
    name: 'svrs-avisos-cte',
    label: 'Portal DF-e do SVRS',
    category: 'news',
    url: CTE_NOTICES,
    parse: (html) => parseSvrsPublications(html, CTE_NOTICES),
    only: (entry) => /\bBP-?e\b/i.test(`${entry.title} ${entry.summary ?? ''}`),
    take: 10,
    documents: [DocumentType.BPe],
  },
  bpePortal('bpe-noticias', 'Noticias', 10),
  bpePortal('bpe-schemas', 'Documentos', 6, /schema/i),
  ...dateNoticeSources(),
];

/** Transporte HTTP injetável: devolve o corpo da resposta como texto. */
export type NewsFetcher = (url: string) => Promise<string>;

/** Resultado da busca: as candidatas e as fontes que falharam (as demais seguem). */
export interface NewsFetchResult {
  readonly candidates: NewsCandidate[];
  readonly failures: { readonly source: string; readonly error: string }[];
}

/**
 * Publicações de uma fonte já como candidatas do feed. Uma página sem nenhuma
 * publicação reconhecida é erro, e não "nada novo": quase sempre é a fonte que
 * mudou de formato, e isso tem de aparecer no log. A exceção é a fonte marcada com
 * `mayBeEmpty`.
 */
export function sourceCandidates(source: NewsSource, body: string): NewsCandidate[] {
  // O filtro de segurança de alguns sites recusa o pedido com uma página de status 200.
  if (/<title>Request Rejected<\/title>/i.test(body)) {
    throw new Error('o site recusou o pedido (Request Rejected)');
  }
  const entries = source.parse(body);
  if (entries.length === 0) {
    if (source.mayBeEmpty) return [];
    throw new Error('nenhuma publicação reconhecida na resposta');
  }
  const only = source.only;
  const kept = only ? entries.filter((entry) => only(entry)) : entries;
  const ordered = source.order ? [...kept].sort(source.order) : kept;
  return ordered
    .slice(0, source.take)
    .filter((entry) => (source.relevant ? source.relevant(entry) : true))
    .map((entry) => ({
      title: entry.title,
      link: entry.link,
      source: source.label,
      category: source.category,
      publishedAt: entry.publishedAt,
      ...(entry.summary ? { summary: entry.summary } : {}),
      ...(source.documents ? { documents: source.documents } : {}),
    }));
}

/**
 * As candidatas com a data da página de cada uma (`pageDate`). A página que falha não
 * derruba a fonte: a notícia entra sem a data, e a leitura seguinte a completa.
 */
function withPageDates(
  source: NewsSource,
  candidates: NewsCandidate[],
  page: NewsFetcher
): Promise<NewsCandidate[]> {
  const { pageDate } = source;
  if (!pageDate) return Promise.resolve(candidates);
  const { origin } = new URL(source.url);
  return Promise.all(
    candidates.map(async (candidate) => {
      const { link, publishedAt } = candidate;
      if (publishedAt || !link || URL.parse(link)?.origin !== origin) return candidate;
      const html = await page(link).catch(() => '');
      return { ...candidate, publishedAt: pageDate(html) };
    })
  );
}

/**
 * Busca todas as fontes em paralelo. Uma fonte que falha (rede, página fora do
 * ar, formato que mudou) só entra em `failures`: as outras seguem, e o feed
 * mantém o que já tinha dela.
 */
export async function fetchNewsSources(
  fetcher: NewsFetcher,
  sources: readonly NewsSource[] = NEWS_SOURCES
): Promise<NewsFetchResult> {
  // Duas fontes podem recortar a mesma página (os avisos do CT-e): um pedido só.
  const pages = new Map<string, Promise<string>>();
  const page = (url: string): Promise<string> => {
    const body = pages.get(url) ?? fetcher(url);
    pages.set(url, body);
    return body;
  };
  const settled = await Promise.allSettled(
    sources.map(async (source) =>
      withPageDates(source, sourceCandidates(source, await page(source.url)), page)
    )
  );
  const candidates: NewsCandidate[] = [];
  const failures: { source: string; error: string }[] = [];
  settled.forEach((result, i) => {
    const source = sources[i]!;
    if (result.status === 'fulfilled') {
      candidates.push(...result.value);
    } else {
      failures.push({
        source: source.name,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  });
  return { candidates, failures };
}
