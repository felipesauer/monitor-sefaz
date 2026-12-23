import type { NewsCategory, NewsItemDTO } from '@monitor-sefaz/contracts';
import { newsYear } from '@monitor-sefaz/contracts/lite';
import { dayKey } from './time.js';
import { NO_DATA } from './labels.js';

/** Rótulo de cada categoria do feed, no singular (selo) e no plural (filtro). */
export const NEWS_CATEGORY_LABEL: Record<NewsCategory, { one: string; many: string }> = {
  'technical-note': { one: 'Nota Técnica', many: 'Notas Técnicas' },
  'technical-report': { one: 'Informe Técnico', many: 'Informes Técnicos' },
  legislation: { one: 'Legislação', many: 'Legislação' },
  news: { one: 'Notícia', many: 'Notícias' },
};

/** Ordem das categorias nos filtros. */
export const NEWS_CATEGORIES: readonly NewsCategory[] = [
  'technical-note',
  'technical-report',
  'legislation',
  'news',
];

export interface NewsFilter {
  category: NewsCategory | 'ALL';
  document: string | 'ALL';
}

export const NO_NEWS_FILTER: NewsFilter = { category: 'ALL', document: 'ALL' };

/** Itens que passam no filtro, na ordem em que vieram (o feed já vem ordenado). */
export function filterNews(items: readonly NewsItemDTO[], filter: NewsFilter): NewsItemDTO[] {
  return items.filter(
    (item) =>
      (filter.category === 'ALL' || item.category === filter.category) &&
      (filter.document === 'ALL' || item.documents.includes(filter.document as never))
  );
}

/**
 * O link só vira <a> quando é http(s). O feed vem de páginas de terceiros:
 * qualquer outro esquema (javascript:, data:…) é descartado.
 */
export function safeNewsLink(link: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * `AAAA-MM-DD` → `DD/MM/AAAA`. Um ISO com horário (o `firstSeenAt`) vira o dia
 * no horário de Brasília, como o resto do painel.
 */
export function formatNewsDate(value: string): string {
  const ms = value.length > 10 ? Date.parse(value) : NaN;
  const day = Number.isNaN(ms) ? value.slice(0, 10) : dayKey(ms);
  const [y, m, d] = day.split('-');
  return y && m && d ? `${d}/${m}/${y}` : value;
}

type DatedItem = Pick<NewsItemDTO, 'title' | 'publishedAt' | 'firstSeenAt' | 'link'>;

/**
 * A data que o item mostra: a de publicação; sem ela, o ano do número da NT ou
 * do ato ("Ajuste SINIEF 01/20" → 2020); só sem nada disso, quando o monitor o
 * viu. O dia em que o monitor viu um ato antigo não diz que ele é novo.
 */
export function newsDateLabel(item: DatedItem): string {
  if (item.publishedAt) return formatNewsDate(item.publishedAt);
  const year = newsYear(item);
  return year ? `publicado em ${year}` : `visto em ${formatNewsDate(item.firstSeenAt)}`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** O que vai no quadro de data: dia e mês, ou o ano quando só ele é conhecido. */
export function newsDay(item: DatedItem): { day: string; month: string } {
  const year = item.publishedAt ? null : newsYear(item);
  if (year) return { day: String(year), month: 'ano' };
  const [, m, d] = formatNewsDate(item.publishedAt ?? item.firstSeenAt)
    .split('/')
    .reverse();
  return { day: d ?? NO_DATA, month: MONTHS[Number(m) - 1] ?? '' };
}

/**
 * Qual item vai em destaque: o primeiro com data de publicação. Um item sem
 * data, por estar no topo, não é necessariamente o mais novo.
 */
export function featuredIndex(items: readonly Pick<NewsItemDTO, 'publishedAt'>[]): number {
  const i = items.findIndex((item) => item.publishedAt);
  return i === -1 ? 0 : i;
}
