import * as cheerio from 'cheerio';
import type { DocumentType } from '@monitor-sefaz/catalog';

/** Uma Nota Técnica publicada, já atribuída ao documento a que se refere. */
export interface TechnicalNote {
  /** Título exibido na lista do portal. */
  readonly title: string;
  /** Link absoluto para o conteúdo, quando presente. */
  readonly link: string | null;
  /** Documento a que a NT se refere (NF-e, CT-e, MDF-e...). */
  readonly document: DocumentType;
  /** Data de publicação (`AAAA-MM-DD`), quando o portal informa; senão `null`. */
  readonly publishedAt: string | null;
}

/** Uma NT como sai do parser, antes de a fonte dizer de qual documento ela é. */
export type ParsedTechnicalNote = Omit<TechnicalNote, 'document'>;

/** Base dos links relativos do portal da NF-e. */
export const NFE_PORTAL_BASE = 'https://www.nfe.fazenda.gov.br/portal/';

/** Base do portal DF-e do SVRS (MDF-e, DC-e...). */
export const SVRS_PORTAL_BASE = 'https://dfe-portal.svrs.rs.gov.br';

/**
 * Valor de um parâmetro do link sem os espaços em branco. Os portais da Receita
 * identificam o arquivo por um código em base64 (`conteudo=tPfSKHC+1jQ=`) e o
 * "+" desse código pode chegar como espaço. Tirar o espaço deixava o código com
 * um caractere a menos, e o link abria outra coisa ou nada. Quando só a troca
 * por "+" fecha o tamanho do base64 (múltiplo de 4), o espaço era um "+"; fora
 * isso o espaço é quebra de linha do HTML e sai.
 */
function cleanQueryValue(value: string): string {
  const removed = value.replace(/\s/g, '');
  if (removed === value || !/^[A-Za-z0-9+/=\s]+$/.test(value)) return removed;
  const plus = value.replace(/ /g, '+').replace(/\s/g, '');
  return removed.length % 4 !== 0 && plus.length % 4 === 0 ? plus : removed;
}

/** O href sem espaços em branco, com o "+" dos códigos do portal de volta. */
export function cleanHref(href: string): string {
  const trimmed = href.trim();
  const at = trimmed.indexOf('?');
  if (at < 0) return trimmed.replace(/\s/g, '');
  const path = trimmed.slice(0, at).replace(/\s/g, '');
  const query = trimmed
    .slice(at + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      if (eq < 0) return pair.replace(/\s/g, '');
      return `${pair.slice(0, eq).replace(/\s/g, '')}=${cleanQueryValue(pair.slice(eq + 1))}`;
    })
    .join('&');
  return `${path}?${query}`;
}

/** Normaliza um href relativo do portal para URL absoluta; mantém http(s) como está. */
function absolutize(href: string | undefined, base: string): string | null {
  if (!href) return null;
  const clean = cleanHref(href);
  if (!clean || clean === '#') return null;
  if (/^https?:\/\//i.test(clean)) return clean;
  return `${base}${clean.replace(/^\/+/, '')}`;
}

/** `dd/mm/aaaa` (ou `dd/mm/aa`) → `aaaa-mm-dd`; data impossível → `null`. */
function toIsoDate(day: string, month: string, year: string): string | null {
  const y = year.length === 2 ? `20${year}` : year;
  const d = Number(day);
  const m = Number(month);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * Data de publicação lida do título, como os portais da Receita escrevem:
 * "Publicada em 07/12/2026", "(Publicado em 26/08/2020)", "(Atualizado em
 * 24/11/2016)", "Publicada em 01/08/24". Sem data no título → `null`.
 */
export function publishedAtFromTitle(title: string): string | null {
  const match = /(?:publicad[ao]|atualizad[ao])\s+em\s+(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/i.exec(
    title
  );
  if (!match) return null;
  return toIsoDate(match[1]!, match[2]!, match[3]!);
}

/**
 * Parser da lista de Notas Técnicas dos portais da Receita (NF-e e CT-e,
 * `listaConteudo.aspx?tipoConteudo=...`). Cada item é um `<span class="tituloConteudo">`
 * dentro de um `<a>`; o link é o `href` dessa âncora, relativo ao portal (`base`).
 *
 * Extrai TODAS as notas da página (não só a primeira) e PERSISTE o link. Função
 * pura, testável por fixture.
 */
export function parseTechnicalNotes(html: string, base = NFE_PORTAL_BASE): ParsedTechnicalNote[] {
  const $ = cheerio.load(html);
  const notes: ParsedTechnicalNote[] = [];
  const seen = new Set<string>();

  $('span.tituloConteudo').each((_, span) => {
    const $span = $(span);
    const title = $span.text().trim().replace(/\s+/g, ' ');
    if (!title) return;

    // O link é o href do <a> ancestral mais próximo (quando existe).
    const href = $span.closest('a').attr('href') ?? $span.parent('a').attr('href');
    const link = absolutize(href, base);

    // Dedup por título+link dentro da mesma página (evita repetição de markup).
    const key = `${title}|${link ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);

    notes.push({ title, link, publishedAt: publishedAtFromTitle(title) });
  });

  return notes;
}

/**
 * Link de um item do SVRS. Os documentos não têm `href`: o `onclick` chama
 * `download_arquivo_estatico('MDFE', 3, 'arquivo.pdf')`, que monta
 * `/<SISTEMA>/DownloadArquivoEstatico/?sistema=..&tipoArquivo=..&nomeArquivo=..`.
 */
function svrsLink(href: string | undefined, onclick: string | undefined): string | null {
  const call = /download_arquivo_estatico\(\s*'([^']+)'\s*,\s*'?(\d+)'?\s*,\s*'([^']+)'\s*\)/.exec(
    onclick ?? ''
  );
  if (call) {
    const [, system, type, name] = call as unknown as [string, string, string, string];
    const query = new URLSearchParams({ sistema: system, tipoArquivo: type, nomeArquivo: name });
    return `${SVRS_PORTAL_BASE}/${system}/DownloadArquivoEstatico/?${query.toString()}`;
  }
  return absolutize(href, `${SVRS_PORTAL_BASE}/`);
}

/** Uma publicação do portal DF-e do SVRS (aviso, notícia ou pacote de schemas). */
export interface SvrsPublication extends ParsedTechnicalNote {
  /** O texto da publicação, sem as tags. */
  readonly summary: string;
  /** Quem publicou, como o portal escreve ("SVRS", "Coordenação Técnica do ENCAT"). */
  readonly agency: string | null;
}

/**
 * Parser das listas de avisos, notícias e documentos do portal DF-e do SVRS. Os
 * avisos e as notícias não têm `href`: o `id` da âncora (`#3023`) é o número da
 * página própria de cada um, abaixo de `pageUrl`.
 */
export function parseSvrsPublications(html: string, pageUrl: string): SvrsPublication[] {
  const $ = cheerio.load(html);
  return $('article.conteudo-lista__item')
    .toArray()
    .flatMap((article) => {
      const $article = $(article);
      const $anchor = $article.find('.conteudo-lista__item__titulo a').first();
      const title = $anchor.text().trim().replace(/\s+/g, ' ');
      if (!title) return [];
      const number = /^#(\d+)$/.exec($anchor.attr('id') ?? '')?.[1];
      const date = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(
        $article.find('time').attr('datetime') ?? ''
      );
      const agency = $article.find('.lista-categoria').first().text().trim().replace(/\s+/g, ' ');
      // O texto colado do Word traz a folha de estilo junto, e ela não é do aviso.
      $article.find('header, style, script').remove();
      $article.find('p, li, br, div').append(' ');
      return [
        {
          title,
          link: number
            ? `${pageUrl}/${number}`
            : svrsLink($anchor.attr('href'), $anchor.attr('onclick')),
          publishedAt: date ? toIsoDate(date[1]!, date[2]!, date[3]!) : null,
          summary: $article.text().trim().replace(/\s+/g, ' '),
          agency: agency || null,
        },
      ];
    });
}

/** O parágrafo fixo do quadro "Janela de Manutenção", que só explica a janela. */
const WINDOW_INTRO = /^As manutenções programadas do ambiente DFe são sempre efetuadas/i;

/**
 * O que o quadro "Janela de Manutenção" do Portal DF-e do SVRS diz do próximo
 * domingo, com o texto como veio, sem o parágrafo que explica a janela. Só se
 * conhece a frase de quando não há manutenção; por isso o parser não interpreta
 * nada. `null` quando a página não tem o quadro (a da DC-e não tem) ou ele não diz nada.
 */
export function parseSvrsMaintenanceWindow(html: string): string | null {
  const $ = cheerio.load(html);
  const $panel = $('section.panel')
    .filter((_, el) =>
      /^janela de manutenção$/i.test($(el).find('.panel-title').first().text().trim())
    )
    .first();
  const $body = $panel.find('.panel-body').first();
  $body.find('style, script').remove();
  $body
    .find('p')
    .filter((_, el) => WINDOW_INTRO.test($(el).text().trim().replace(/\s+/g, ' ')))
    .remove();
  $body.find('p, li, br, div').append(' ');
  return $body.text().trim().replace(/\s+/g, ' ') || null;
}

/**
 * O título é de uma NT: "Nota Técnica" por extenso, ou "NT" e o número logo no começo.
 * "Schemas NT 2024.001" é o pacote de arquivos da NT, e não ela.
 */
const NOTE_TITLE = /nota\s+t[ée]cnica|^NT\s+\d{4}\.\d{3}/i;

/**
 * Parser da página de documentos do portal DF-e do SVRS (`/<Doc>/Documentos`).
 * Cada documento é um `article.conteudo-lista__item`, com a data num `<time>` e o
 * título no `h2`. A página mistura manuais, esquemas e NTs: só as NTs ficam.
 */
export function parseSvrsTechnicalNotes(html: string): ParsedTechnicalNote[] {
  const $ = cheerio.load(html);
  const notes: ParsedTechnicalNote[] = [];
  const seen = new Set<string>();

  $('article.conteudo-lista__item').each((_, article) => {
    const $article = $(article);
    const $anchor = $article.find('.conteudo-lista__item__titulo a').first();
    const title = ($anchor.text() || $article.find('.conteudo-lista__item__titulo').text())
      .trim()
      .replace(/\s+/g, ' ');
    if (!NOTE_TITLE.test(title)) return;

    const link = svrsLink($anchor.attr('href'), $anchor.attr('onclick'));
    const date = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(
      $article.find('time').attr('datetime') ?? $article.find('time').text()
    );
    const publishedAt = date
      ? toIsoDate(date[1]!, date[2]!, date[3]!)
      : publishedAtFromTitle(title);

    const key = `${title}|${link ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);

    notes.push({ title, link, publishedAt });
  });

  return notes;
}
