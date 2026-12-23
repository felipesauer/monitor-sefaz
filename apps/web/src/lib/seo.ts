import { UF_INFO, type UF } from '@monitor-sefaz/catalog';
import { TOPIC_FEEDS } from './feedPaths.js';
import { feedPath, feedTitle, NFSE_FEED_PATH, NFSE_FEED_TITLE } from './feed.js';
import { INCIDENT_PAGE_TITLE } from './incidentRecord.js';
import { AUTHORIZER_NAME, inUf } from './labels.js';
import { authorizerCoverage } from './ufFacts.js';
import {
  authorizerPage,
  INCIDENT,
  pagePath,
  reportPage,
  type Page,
  type VirtualAuthorizer,
} from './pages.js';
import { monthName } from './reports.js';
import { PUBLIC_SITE_URL } from './selfHost.js';

/**
 * Metadados de cada página: title, description, canonical, Open Graph e
 * JSON-LD, escritos no HTML pelo prerender. Ficam em código, e não no
 * index.html, para que todas as páginas saiam da mesma fonte.
 */

/** URL pública do deploy oficial. Um fork sobrescreve com SITE_URL no build. */
export const DEFAULT_SITE_URL = PUBLIC_SITE_URL;

/**
 * URL pública absoluta do site, sempre com barra final. Open Graph e canonical
 * NÃO aceitam caminho relativo: o crawler precisa da URL completa.
 */
export function resolveSiteUrl(raw: string | undefined): string {
  const url = raw?.trim() || DEFAULT_SITE_URL;
  return url.replace(/\/?$/, '/');
}

export interface PageMeta {
  title: string;
  description: string;
  /** URL canônica, absoluta. */
  url: string;
  ogTitle: string;
  ogDescription: string;
  twitterDescription: string;
  /** Dados estruturados (schema.org). */
  jsonLd: Record<string, unknown>;
  /** Feed RSS próprio da página (o da UF), anunciado ao lado do feed geral. */
  feed?: { path: string; title: string };
  /** Fora do índice dos buscadores. */
  noindex?: boolean;
}

export function homeMeta(siteUrl: string): PageMeta {
  const ogTitle = 'Monitor SEFAZ | a SEFAZ está fora do ar?';
  return {
    title:
      'Monitor SEFAZ | Status em Tempo Real (NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom, NF3e)',
    description:
      'A SEFAZ está fora do ar? Veja o status em tempo real dos webservices de NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e nas 27 UFs. Monitor open-source, gratuito e sem necessidade de certificado digital.',
    url: siteUrl,
    ogTitle,
    ogDescription:
      'Status em tempo real dos webservices da SEFAZ: NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e nas 27 UFs. Open-source e sem certificado digital.',
    twitterDescription:
      'Status em tempo real dos webservices da SEFAZ: NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e nas 27 UFs.',
    // Ajuda o buscador a entender que isto é uma ferramenta de consulta, e não
    // uma página institucional qualquer.
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Monitor SEFAZ',
      url: siteUrl,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      inLanguage: 'pt-BR',
      description:
        'Monitor de disponibilidade dos webservices da SEFAZ para NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e nas 27 UFs.',
      license: 'https://opensource.org/licenses/MIT',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL' },
    },
  };
}

/**
 * Página de uma UF. Título e descrição miram como a busca acontece: "sefaz sp
 * fora do ar", "status nfe sefaz mg", "sefaz rs instável hoje": e cabem no
 * que o Google exibe (~60 e ~160 caracteres).
 */
export function ufMeta(uf: UF, siteUrl: string, lastmod: string): PageMeta {
  const url = `${siteUrl}${pagePath({ kind: 'uf', uf })}`;
  const sefaz = `SEFAZ-${uf}`;
  const title = `${sefaz} fora do ar ou instável? Status da NF-e hoje`;
  const description = `A ${sefaz} está fora do ar ou instável hoje? Status de NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e ${inUf(uf)} e o que fazer em contingência.`;
  return {
    title,
    description,
    url,
    ogTitle: `Status da ${sefaz} ao vivo | Monitor SEFAZ`,
    feed: { path: feedPath(uf), title: feedTitle(uf) },
    ogDescription: description,
    twitterDescription: description,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          name: title,
          description,
          inLanguage: 'pt-BR',
          dateModified: lastmod,
          isPartOf: { '@type': 'WebSite', name: 'Monitor SEFAZ', url: siteUrl },
          about: {
            '@type': 'State',
            name: UF_INFO[uf].nome,
            alternateName: uf,
            containedInPlace: { '@type': 'Country', name: 'Brasil' },
          },
          breadcrumb: { '@id': `${url}#breadcrumb` },
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${url}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Monitor SEFAZ', item: siteUrl },
            { '@type': 'ListItem', position: 2, name: sefaz, item: url },
          ],
        },
      ],
    },
  };
}

/** Página de uma aba fixa (contingência, notícias): WebPage com trilha. */
function tabMeta(
  page: Page,
  siteUrl: string,
  lastmod: string,
  text: { title: string; description: string; ogTitle: string; crumb: string }
): PageMeta {
  const url = `${siteUrl}${pagePath(page)}`;
  return {
    title: text.title,
    description: text.description,
    url,
    ogTitle: text.ogTitle,
    ogDescription: text.description,
    twitterDescription: text.description,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          name: text.title,
          description: text.description,
          inLanguage: 'pt-BR',
          dateModified: lastmod,
          isPartOf: { '@type': 'WebSite', name: 'Monitor SEFAZ', url: siteUrl },
          breadcrumb: { '@id': `${url}#breadcrumb` },
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${url}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Monitor SEFAZ', item: siteUrl },
            { '@type': 'ListItem', position: 2, name: text.crumb, item: url },
          ],
        },
      ],
    },
  };
}

/** Aba de contingência: mira "sefaz em contingência", "svc-an ativo", "svc-sp cte", "epec". */
export function contingencyMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'contingency' }, siteUrl, lastmod, {
    title: 'SEFAZ em contingência hoje? SVC-AN, SVC-RS, SVC-SP e EPEC',
    description:
      'Quais serviços da SEFAZ estão em contingência agora, para qual SVC vão a NF-e e o CT-e de cada UF e como emitir cada documento em contingência.',
    ogTitle: 'Contingência da SEFAZ por documento e estado | Monitor SEFAZ',
    crumb: 'Contingência',
  });
}

/** Aba de notícias: o feed de NTs, informes e legislação. */
export function newsMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'news' }, siteUrl, lastmod, {
    title: 'Notícias da SEFAZ: Notas Técnicas, Informes e Ajustes SINIEF',
    description:
      'Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias da Receita, Fazenda e CGIBS sobre NF-e, NFC-e, CT-e, MDF-e e outros DF-e, de hora em hora.',
    ogTitle: 'Notícias da SEFAZ e dos DF-e | Monitor SEFAZ',
    crumb: 'Notícias',
  });
}

/** Aba de disponibilidade: mira "qual sefaz cai mais", "ranking sefaz". */
export function rankingMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'ranking' }, siteUrl, lastmod, {
    title: 'Qual SEFAZ cai mais? Disponibilidade por estado no mês',
    description:
      'Ranking mensal de disponibilidade dos webservices da SEFAZ nas 27 UFs, no geral e por documento (NF-e, NFC-e, CT-e, MDF-e), medido de 5 em 5 minutos.',
    ogTitle: 'Disponibilidade da SEFAZ por estado | Monitor SEFAZ',
    crumb: 'Disponibilidade',
  });
}

/** Aba de ocorrências: mira "sefaz caiu ontem", "histórico de quedas da sefaz". */
export function incidentsMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'incidents' }, siteUrl, lastmod, {
    title: 'Histórico de quedas da SEFAZ nos últimos 90 dias',
    description:
      'Cada queda ou instabilidade dos webservices da SEFAZ nos últimos 90 dias, por estado e documento, com início, fim e duração, medida de 5 em 5 minutos.',
    ogTitle: 'Ocorrências da SEFAZ | Monitor SEFAZ',
    crumb: 'Ocorrências',
  });
}

/**
 * Registro de uma ocorrência. O HTML é o mesmo para todas (a ocorrência vem no `#`), e
 * sem ela não há o que ler: fica fora do índice.
 */
export function incidentMeta(siteUrl: string, lastmod: string): PageMeta {
  const meta = tabMeta(INCIDENT, siteUrl, lastmod, {
    title: INCIDENT_PAGE_TITLE,
    description:
      'O registro de uma queda ou instabilidade da SEFAZ no Monitor SEFAZ: documento, estado, início, fim e duração, com versão para imprimir.',
    ogTitle: INCIDENT_PAGE_TITLE,
    crumb: 'Registro de ocorrência',
  });
  return { ...meta, noindex: true };
}

/** Aba de integrações: mira "api sefaz status", "badge sefaz", "mcp sefaz". */
export function integrationsMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'integrations' }, siteUrl, lastmod, {
    title: 'API, selo, widget, RSS, CLI e MCP do status da SEFAZ',
    description:
      'API pública sem chave, selo SVG, quadro para iframe, RSS por estado, linha de comando e servidor MCP para levar o status da SEFAZ ao seu sistema.',
    ogTitle: 'Integrações do Monitor SEFAZ',
    crumb: 'Integrações',
  });
}

/** Página da NFS-e Nacional: mira "nfse nacional fora do ar", "sefin nacional instável". */
export function nfseMeta(siteUrl: string, lastmod: string): PageMeta {
  const meta = tabMeta({ kind: 'nfse' }, siteUrl, lastmod, {
    title: 'NFS-e Nacional fora do ar? Status da Sefin e do ADN',
    description:
      'Se a emissão (Sefin Nacional) e a consulta (ADN) da NFS-e Nacional estão no ar agora, e se o seu município já aderiu e já opera por ela.',
    ogTitle: 'NFS-e Nacional | Monitor SEFAZ',
    crumb: 'NFS-e Nacional',
  });
  return { ...meta, feed: { path: NFSE_FEED_PATH, title: NFSE_FEED_TITLE } };
}

/** Página do BP-e: mira "bp-e fora do ar", "nota técnica bp-e", "bp-e reforma tributária". */
export function bpeMeta(siteUrl: string, lastmod: string): PageMeta {
  const meta = tabMeta({ kind: 'bpe' }, siteUrl, lastmod, {
    title: 'BP-e fora do ar? Status, Notas Técnicas e reforma tributária',
    description:
      'Status do BP-e na SEFAZ de cada estado, as Notas Técnicas com a data de produção, a reforma tributária (IBS e CBS) e alertas no Slack por assunto.',
    ogTitle: 'BP-e: status, prazos e notícias | Monitor SEFAZ',
    crumb: 'BP-e',
  });
  return { ...meta, feed: TOPIC_FEEDS.bpe };
}

/** Agenda: mira "cronograma nota técnica nf-e", "quando entra em produção a NT 2025.002". */
export function agendaMeta(siteUrl: string, lastmod: string): PageMeta {
  const meta = tabMeta({ kind: 'agenda' }, siteUrl, lastmod, {
    title: 'Agenda das Notas Técnicas: datas de homologação e produção',
    description:
      'Quando cada Nota Técnica da NF-e, NFC-e, CT-e, MDF-e, BP-e, NFCom e NF3e entra em homologação e em produção, em ordem de data, com RSS e calendário.',
    ogTitle: 'Agenda das mudanças por documento | Monitor SEFAZ',
    crumb: 'Agenda',
  });
  return { ...meta, feed: TOPIC_FEEDS.agenda };
}

/** Índice dos relatórios mensais: mira "relatório disponibilidade sefaz". */
export function reportsMeta(siteUrl: string, lastmod: string): PageMeta {
  return tabMeta({ kind: 'reports' }, siteUrl, lastmod, {
    title: 'Relatórios mensais de disponibilidade da SEFAZ',
    description:
      'Um relatório fixo por mês: quanto tempo a SEFAZ de cada estado ficou no ar, por documento, e as ocorrências mais longas, medido de 5 em 5 minutos.',
    ogTitle: 'Relatórios mensais | Monitor SEFAZ',
    crumb: 'Relatórios mensais',
  });
}

/** Relatório de um mês: mira "sefaz novembro 2026", "quedas da sefaz em novembro". */
export function reportMeta(month: string, siteUrl: string, lastmod: string): PageMeta {
  const name = monthName(month);
  return tabMeta(reportPage(month), siteUrl, lastmod, {
    title: `SEFAZ em ${name}: disponibilidade e quedas`,
    description: `Relatório de ${name}: quanto tempo os webservices da SEFAZ de cada estado ficaram no ar, por documento, e as ocorrências mais longas do mês.`,
    ogTitle: `Relatório de ${name} | Monitor SEFAZ`,
    crumb: `Relatório de ${name}`,
  });
}

/** O nome curto de cada ambiente virtual, para caber no título da busca. */
const AUTHORIZER_SHORT: Record<VirtualAuthorizer, string> = {
  SVRS: 'Sefaz Virtual do RS',
  SVAN: 'Sefaz Virtual Nacional',
  SVSP: 'Sefaz Virtual de SP',
};

/** Página de um ambiente virtual: mira "svrs fora do ar", "sefaz virtual rs instável". */
export function authorizerMeta(
  code: VirtualAuthorizer,
  siteUrl: string,
  lastmod: string
): PageMeta {
  const ufs = new Set(authorizerCoverage(code).flatMap((c) => c.ufs)).size;
  const states = ufs === 1 ? 'o estado que cai' : `os ${ufs} estados que caem`;
  return tabMeta(authorizerPage(code), siteUrl, lastmod, {
    title: `${code} fora do ar? Status da ${AUTHORIZER_SHORT[code]}`,
    description: `Se o ${code} (${AUTHORIZER_NAME[code]}) está no ar agora, por documento, ${states} junto com ele e as quedas dos últimos 90 dias.`,
    ogTitle: `${code}: ${AUTHORIZER_NAME[code]} | Monitor SEFAZ`,
    crumb: code,
  });
}

export function pageMeta(page: Page, siteUrl: string, lastmod: string): PageMeta {
  switch (page.kind) {
    case 'home':
      return homeMeta(siteUrl);
    case 'contingency':
      return contingencyMeta(siteUrl, lastmod);
    case 'news':
      return newsMeta(siteUrl, lastmod);
    case 'ranking':
      return rankingMeta(siteUrl, lastmod);
    case 'incidents':
      return incidentsMeta(siteUrl, lastmod);
    case 'incident':
      return incidentMeta(siteUrl, lastmod);
    case 'integrations':
      return integrationsMeta(siteUrl, lastmod);
    case 'nfse':
      return nfseMeta(siteUrl, lastmod);
    case 'bpe':
      return bpeMeta(siteUrl, lastmod);
    case 'agenda':
      return agendaMeta(siteUrl, lastmod);
    case 'reports':
      return reportsMeta(siteUrl, lastmod);
    case 'report':
      return reportMeta(page.month, siteUrl, lastmod);
    case 'authorizer':
      return authorizerMeta(page.code, siteUrl, lastmod);
    default:
      return ufMeta(page.uf, siteUrl, lastmod);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** JSON para dentro de <script>: sem `<` cru, nenhum texto fecha a tag. */
function scriptJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/**
 * Códigos de verificação de propriedade: Google Search Console
 * (google-site-verification) e Bing Webmaster Tools (msvalidate.01).
 */
export interface SiteVerification {
  google?: string;
  bing?: string;
}

/**
 * Token de verificação a partir do que foi colado na variável de build: o
 * token puro ou a <meta> inteira, como o Search Console e o Bing a exibem.
 * Colagem sem jeito de token falha alto em vez de gerar uma tag que nunca
 * verificaria.
 */
export function verificationToken(name: string, raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const token = /content\s*=\s*["']([^"']*)["']/i.exec(value)?.[1]?.trim() ?? value;
  if (!/^[\w\-+/=.]+$/.test(token)) {
    throw new Error(`${name} não parece um código de verificação: ${JSON.stringify(raw)}`);
  }
  return token;
}

/**
 * Nome do arquivo do método "Arquivo HTML" do Search Console
 * (google1a2b3c4d5e6f7a8b.html), quando é isso que veio no lugar do código da
 * meta tag. O prerender grava o arquivo na raiz do site, e a meta tag fica de
 * fora: com esse valor ela não verificaria nada.
 */
export function googleVerificationFile(raw: string | undefined): string | null {
  const value = raw?.trim();
  return value && /^google[0-9a-f]+\.html$/i.test(value) ? value : null;
}

/** Tags do <head> de uma página, na indentação do index.html. */
export function renderHead(
  meta: PageMeta,
  siteUrl: string,
  verification: SiteVerification = {}
): string {
  const image = `${siteUrl}og-image.png`;
  const google = googleVerificationFile(verification.google)
    ? null
    : verificationToken('GOOGLE_SITE_VERIFICATION', verification.google);
  const bing = verificationToken('BING_SITE_VERIFICATION', verification.bing);
  const tags = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    ...(meta.noindex ? ['<meta name="robots" content="noindex" />'] : []),
    `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
    // O robots.txt não serve aqui: buscador só o lê na raiz do domínio, e o
    // site mora num subcaminho do github.io. Não é padrão oficial, mas é o
    // aviso que dá para deixar em cada página.
    `<link rel="sitemap" type="application/xml" title="Sitemap" href="${escapeHtml(`${siteUrl}sitemap.xml`)}" />`,
    // Leitores de RSS acham o feed de ocorrências por esta tag.
    `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(feedTitle())}" href="${escapeHtml(`${siteUrl}${feedPath()}`)}" />`,
    ...(meta.feed
      ? [
          `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(meta.feed.title)}" href="${escapeHtml(`${siteUrl}${meta.feed.path}`)}" />`,
        ]
      : []),
    ...(google ? [`<meta name="google-site-verification" content="${escapeHtml(google)}" />`] : []),
    ...(bing ? [`<meta name="msvalidate.01" content="${escapeHtml(bing)}" />`] : []),
    // Open Graph / Twitter: sem isto, o link compartilhado no WhatsApp ou no
    // LinkedIn aparece como texto cru, sem título, resumo ou imagem.
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Monitor SEFAZ" />',
    '<meta property="og:locale" content="pt_BR" />',
    `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.ogDescription)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="Monitor SEFAZ: 216 serviços, 27 UFs, cadência de 5 minutos." />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(meta.ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.twitterDescription)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<script type="application/ld+json">${scriptJson(meta.jsonLd)}</script>`,
  ];
  return tags.join('\n    ');
}
