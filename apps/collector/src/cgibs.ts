/**
 * Notícias do Comitê Gestor do IBS (cgibs.gov.br). Foi lá que saiu, em 19/12/2026, o
 * acordo para adiar o início da cobrança do IBS e da CBS, que os portais fiscais não deram.
 *
 * A lista completa (`/noticias`) é montada no navegador a partir de um endereço que, desde
 * 29/12/2026, o site recusa a programas, assim como o `/rss`. O monitor não se passa por
 * navegador: lê a página inicial, que é aberta e traz as notícias mais novas no HTML.
 */
import { decodeEntities } from './newsFeed.js';
import type { SourceEntry } from './newsSources.js';

export const CGIBS_SITE = 'https://www.cgibs.gov.br';

/** A página inicial: o destaque e as três notícias seguintes, sem a data. */
export const CGIBS_NEWS = `${CGIBS_SITE}/inicial`;

/** São quatro notícias. Os limites são para uma resposta malformada não travar a leitura. */
const MAX_ITEMS = 20;
const MAX_ITEM_CHARS = 20_000;

function text(raw: string): string {
  return decodeEntities(raw.replace(/<[^<>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** As notícias da página inicial, com o link absoluto. A data está na página de cada uma. */
export function parseCgibsNews(html: string): SourceEntry[] {
  const entries: SourceEntry[] = [];
  const blocks = html
    .split(/class="lista-publicacoes-modular-2__item__corpo"/)
    .slice(1, MAX_ITEMS + 1);
  for (const item of blocks) {
    const block = item.slice(0, MAX_ITEM_CHARS);
    const anchor =
      /<h4 class="lista-publicacoes-modular-2__item__titulo">\s*<a href="([^"<>]+)"[^<>]*>([\s\S]*?)<\/a>/i.exec(
        block
      );
    const title = text(anchor?.[2] ?? '');
    const link = URL.parse(decodeEntities(anchor?.[1] ?? '').trim(), CGIBS_SITE);
    if (!title || !link) continue;
    const summary = /<p class="lista-publicacoes-modular-2__item__descricao">([\s\S]*?)<\/p>/i.exec(
      block
    );
    entries.push({
      title,
      link: link.toString(),
      publishedAt: null,
      ...(summary ? { summary: text(summary[1] ?? '') } : {}),
    });
  }
  return entries;
}

/** O dia da publicação, na página da notícia (`AAAA-MM-DD`, em Brasília); `null` sem ele. */
export function cgibsNewsDate(html: string): string | null {
  return (
    /<meta property="article:published_time" content="(\d{4}-\d{2}-\d{2})T/i.exec(html)?.[1] ?? null
  );
}
