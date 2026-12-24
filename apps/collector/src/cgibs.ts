/**
 * Notícias do Comitê Gestor do IBS (cgibs.gov.br). A página `/noticias` monta a
 * lista no navegador, a partir de um JSON cujo campo `body` é o HTML da lista,
 * da mais nova para a mais antiga. Foi lá que saiu, em 19/12/2026, o acordo para
 * adiar o início da cobrança do IBS e da CBS, que os portais fiscais não deram.
 */
import { decodeEntities } from './newsFeed.js';
import type { SourceEntry } from './newsSources.js';

export const CGIBS_SITE = 'https://www.cgibs.gov.br';

/** O JSON da lista de notícias: `id=104` é a página `/noticias`. */
export const CGIBS_NEWS = `${CGIBS_SITE}/_service/conteudo/pagedlistfilho?id=104&templatename=pagina.listanoticias.cards&currentPage=1&pageSize=20`;

/** O pedido traz 20 itens. Os limites são para uma resposta malformada não travar a leitura. */
const MAX_ITEMS = 100;
const MAX_ITEM_CHARS = 20_000;

function text(raw: string): string {
  return decodeEntities(raw.replace(/<[^<>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** As notícias do JSON, com o link absoluto e a data do `time[datetime]`. */
export function parseCgibsNews(body: string): SourceEntry[] {
  let html: unknown;
  try {
    html = (JSON.parse(body) as { body?: unknown }).body;
  } catch {
    return [];
  }
  if (typeof html !== 'string') return [];
  const entries: SourceEntry[] = [];
  const blocks = html.split(/class="artigo__listapaginas__item__corpo"/).slice(1, MAX_ITEMS + 1);
  for (const item of blocks) {
    const block = item.slice(0, MAX_ITEM_CHARS);
    const anchor =
      /<h3 class="artigo__listapaginas__item__titulo">\s*<a href="([^"<>]+)"[^<>]*>([\s\S]*?)<\/a>/i.exec(
        block
      );
    if (!anchor) continue;
    const title = text(anchor[2] ?? '');
    if (!title) continue;
    const date = /<time[^<>]*datetime="(\d{4}-\d{2}-\d{2})/i.exec(block)?.[1] ?? null;
    const summary = /<p class="artigo__listapaginas__item__descricao">([\s\S]*?)<\/p>/i.exec(block);
    const href = decodeEntities(anchor[1] ?? '').trim();
    entries.push({
      title,
      link: new URL(href, CGIBS_SITE).toString(),
      publishedAt: date,
      ...(summary ? { summary: text(summary[1] ?? '') } : {}),
    });
  }
  return entries;
}
