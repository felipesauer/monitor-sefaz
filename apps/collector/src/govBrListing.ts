/**
 * Listagem de notícias dos sites do gov.br (`/assuntos/noticias/AAAA/<mês>`).
 * O `/RSS` da raiz de notícias desses sites devolve as páginas da estrutura
 * ("Carrossel", "Coleção", "Sped"), não as notícias; o `/RSS` do mês traz só
 * 15 itens e fora de ordem. A página do mês traz todas, com a data de cada uma.
 */
import { decodeEntities } from './newsFeed.js';
import type { SourceEntry } from './newsSources.js';

/** Os meses como aparecem no caminho do gov.br: sem acento ("marco"). */
const MONTHS = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/**
 * Endereço da listagem do mês de `now` no fuso de Brasília, ou de `monthsBack`
 * meses antes (o anterior cobre a virada do mês). `base` é o caminho das
 * notícias do site, sem barra final.
 */
export function govBrMonthUrl(base: string, now: Date, monthsBack = 0): string {
  const brasilia = new Date(now.getTime() - 3 * 3_600_000);
  const index = brasilia.getUTCFullYear() * 12 + brasilia.getUTCMonth() - monthsBack;
  const year = Math.floor(index / 12);
  return `${base}/${year}/${MONTHS[index % 12]}`;
}

/** Folga larga sobre um mês cheio e sobre o maior item: uma página malformada não trava a leitura. */
const MAX_ITEMS = 300;
const MAX_ITEM_CHARS = 20_000;

function text(raw: string): string {
  return decodeEntities(raw.replace(/<[^<>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Notícias da listagem, na ordem da página: título e link do `h2.titulo`, data
 * (`DD/MM/AAAA`) do `span.data` e o resumo que vem depois dela.
 */
export function parseGovBrListing(html: string): SourceEntry[] {
  const blocks = html
    .split(/<h2 class="titulo">/i)
    .slice(1, MAX_ITEMS + 1)
    .map((block) => block.slice(0, MAX_ITEM_CHARS));
  const entries: SourceEntry[] = [];
  for (const block of blocks) {
    const anchor = /<a\s[^<>]*href="([^"<>]+)"[^<>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!anchor) continue;
    const title = text(anchor[2] ?? '');
    if (!title) continue;
    const date = /<span class="data">\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/span>/i.exec(block);
    // O resumo é o texto da `span.descricao` depois do separador " - ".
    const summary =
      /<span class="data">[\s\S]*?<\/span>\s*<span>\s*-\s*<\/span>([\s\S]*?)<\/span>/i.exec(block);
    entries.push({
      title,
      link: decodeEntities(anchor[1] ?? '').trim(),
      publishedAt: date ? `${date[3]}-${date[2]}-${date[1]}` : null,
      ...(summary ? { summary: text(summary[1] ?? '') } : {}),
    });
  }
  return entries;
}
