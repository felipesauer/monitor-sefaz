import type { NewsCategory, NewsItemDTO } from '@monitor-sefaz/contracts';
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

/** A data que o item mostra: a de publicação, ou quando o monitor o viu primeiro. */
export function newsDateLabel(item: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt'>): string {
  return item.publishedAt
    ? formatNewsDate(item.publishedAt)
    : `visto em ${formatNewsDate(item.firstSeenAt)}`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Dia e mês abreviado da publicação (ou de quando o monitor a viu), para o quadro de data. */
export function newsDay(item: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt'>): {
  day: string;
  month: string;
} {
  const [, m, d] = formatNewsDate(item.publishedAt ?? item.firstSeenAt)
    .split('/')
    .reverse();
  return { day: d ?? NO_DATA, month: MONTHS[Number(m) - 1] ?? '' };
}
