/**
 * Leitor mínimo de feeds RSS 2.0, RSS 1.0 (RDF, o formato do `/RSS` dos sites
 * do gov.br) e Atom. Só o que o feed de notícias usa: título, link, data e
 * resumo de cada item. Função pura, sem dependência de parser XML: os feeds
 * dessas fontes são simples, e um item que não dá para ler é descartado.
 */

/** Um item do feed, já com o texto decodificado. */
export interface FeedEntry {
  readonly title: string;
  readonly link: string | null;
  /** Data de publicação (`AAAA-MM-DD`), quando o feed informa e ela é válida. */
  readonly publishedAt: string | null;
  /** Resumo em texto puro (sem HTML), usado só para decidir se o item é relevante. */
  readonly summary: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  // As letras e a pontuação do português que os portais escrevem por nome (`&ecirc;`).
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  igrave: 'ì',
  icirc: 'î',
  iuml: 'ï',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Eacute: 'É',
  Egrave: 'È',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Iacute: 'Í',
  Igrave: 'Ì',
  Icirc: 'Î',
  Iuml: 'Ï',
  Oacute: 'Ó',
  Ograve: 'Ò',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Uacute: 'Ú',
  Ugrave: 'Ù',
  Ucirc: 'Û',
  Uuml: 'Ü',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ordm: 'º',
  ordf: 'ª',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
};

/** Decodifica as entidades XML/HTML mais comuns, incluindo as numéricas. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const value =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : match;
    }
    return NAMED_ENTITIES[code] ?? NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Texto de um nó: tira o CDATA, as tags internas e normaliza os espaços. */
function textOf(raw: string): string {
  const cdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // O CDATA costuma trazer HTML escapado no RSS 2.0: decodifica antes de tirar as tags.
  return decodeEntities(decodeEntities(cdata).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Conteúdo do primeiro `<tag>` (com ou sem prefixo de namespace) dentro do bloco. */
function child(block: string, tags: readonly string[]): string | null {
  for (const tag of tags) {
    const escaped = tag.replace(':', '\\:');
    const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i').exec(block);
    if (match) return match[1] ?? '';
  }
  return null;
}

/** `href` do `<link>` do Atom, preferindo o `rel="alternate"` (ou sem `rel`). */
function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1] ?? '');
  const pick =
    links.find((attrs) => /rel\s*=\s*["']alternate["']/i.test(attrs)) ??
    links.find((attrs) => !/rel\s*=/i.test(attrs)) ??
    links[0];
  const href = pick ? /href\s*=\s*["']([^"']+)["']/i.exec(pick)?.[1] : undefined;
  return href ? decodeEntities(href.trim()) : null;
}

/** `rdf:about` do item RSS 1.0, que é o link do item quando falta o `<link>`. */
function rdfAbout(open: string): string | null {
  const about = /rdf:about\s*=\s*["']([^"']+)["']/i.exec(open)?.[1];
  return about ? decodeEntities(about.trim()) : null;
}

/**
 * Data de um item em `AAAA-MM-DD`. Aceita ISO 8601 (Atom, `dc:date`) e RFC 822
 * (`pubDate` do RSS 2.0). A data sai no fuso de Brasília quando o texto traz
 * hora, para uma notícia das 22h de um dia não virar o dia seguinte em UTC.
 */
export function feedDate(raw: string | null): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return text;
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return null;
  const brasilia = new Date(time - 3 * 3_600_000);
  return brasilia.toISOString().slice(0, 10);
}

/** Itens de um feed RSS 2.0, RSS 1.0 ou Atom, na ordem do feed. */
export function parseFeed(xml: string): FeedEntry[] {
  const blocks = [...xml.matchAll(/<(item|entry)\b([^>]*)>([\s\S]*?)<\/\1>/gi)];
  const entries: FeedEntry[] = [];
  for (const match of blocks) {
    const kind = (match[1] ?? '').toLowerCase();
    const open = match[2] ?? '';
    const block = match[3] ?? '';
    const rawTitle = child(block, ['title']);
    const title = rawTitle === null ? '' : textOf(rawTitle);
    if (!title) continue;

    let link: string | null;
    if (kind === 'entry') {
      link = atomLink(block);
    } else {
      const rawLink = child(block, ['link']);
      link = rawLink !== null && textOf(rawLink) ? textOf(rawLink) : rdfAbout(open);
    }

    const date = child(block, ['pubDate', 'dc:date', 'published', 'updated']);
    const summary = child(block, ['description', 'summary', 'content']);
    entries.push({
      title,
      link,
      publishedAt: feedDate(date === null ? null : textOf(date)),
      summary: summary === null ? '' : textOf(summary),
    });
  }
  return entries;
}
