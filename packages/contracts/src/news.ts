import { z } from 'zod';
import { documentTypeSchema } from './schemas.js';
import { technicalNoteSortKey } from './technical-notes.js';

/**
 * Notícias do mundo SEFAZ: o feed que a coleta do Actions monta a partir das
 * publicações oficiais (Notas Técnicas, Informes Técnicos, Ajustes SINIEF e as
 * notícias da Receita sobre documentos fiscais) e publica como `news.json`.
 * O site só lê o arquivo; nada aqui é buscado no navegador nem no Worker.
 */

/** Tipo da publicação, para o filtro da aba de notícias. */
export const newsCategorySchema = z.enum([
  'technical-note',
  'technical-report',
  'legislation',
  'news',
]);
export type NewsCategory = z.infer<typeof newsCategorySchema>;

/** Uma publicação no feed. */
export const newsItemSchema = z.object({
  /** Chave estável da publicação (link normalizado, ou fonte + título). */
  id: z.string(),
  title: z.string(),
  link: z.string().nullable(),
  /** Rótulo da fonte para exibição: "Portal da NF-e", "Receita Federal"… */
  source: z.string(),
  category: newsCategorySchema,
  /** Documentos de que a publicação trata, quando dá para dizer pelo título. */
  documents: z.array(documentTypeSchema),
  /** Data de publicação (`AAAA-MM-DD`) que a fonte informa; `null` quando não informa. */
  publishedAt: z.string().nullable(),
  /** ISO 8601 — quando a coleta viu a publicação pela primeira vez. */
  firstSeenAt: z.string(),
});
export type NewsItemDTO = z.infer<typeof newsItemSchema>;

/** O arquivo `news.json`: o feed já ordenado, da publicação mais recente à mais antiga. */
export const newsFileSchema = z.object({
  updatedAt: z.string(),
  items: z.array(newsItemSchema),
});
export type NewsFileDTO = z.infer<typeof newsFileSchema>;

/** Quantas publicações o `news.json` guarda; as mais antigas saem primeiro. */
export const NEWS_MAX_ITEMS = 150;

/**
 * Chave para ordenar o feed (ordem decrescente de string). A mesma regra das
 * Notas Técnicas: a data de publicação; sem ela, o ano do número da NT
 * ("Nota Técnica 2018.001" → 2018); e só sem nenhum dos dois, o dia em que a
 * coleta viu a publicação. Sem o ano, as NTs antigas sem data, vistas pela
 * primeira vez hoje, iriam para o topo do feed.
 */
export function newsSortKey(
  item: Pick<NewsItemDTO, 'title' | 'publishedAt' | 'firstSeenAt'>
): string {
  return technicalNoteSortKey(item);
}

/** Compara duas publicações para `sort`: a mais recente primeiro. */
export function compareNewsItems(
  a: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt' | 'title'>,
  b: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt' | 'title'>
): number {
  return newsSortKey(b).localeCompare(newsSortKey(a)) || a.title.localeCompare(b.title, 'pt-BR');
}
