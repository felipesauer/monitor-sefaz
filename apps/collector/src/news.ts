import {
  compareNewsItems,
  isTaxReform,
  NEWS_MAX_ITEMS,
  type CitedNoteDTO,
  type NotificationEventDTO,
  type NewsCategory,
  type NewsFileDTO,
  type NewsItemDTO,
  type TechnicalNoteDTO,
} from '@monitor-sefaz/contracts';
import { DocumentType } from '@monitor-sefaz/catalog';
import { publishedAtFromTitle } from '@monitor-sefaz/core';
import { burstPayload, MAX_PUBLICATIONS_PER_READ } from './burst.js';
import { citedNotes, svrsNoticeNumber } from './dateNotices.js';
import { normalizeLink } from './normalizeLink.js';
import { mergeSameNews } from './sameNews.js';
import { isLinkWithoutPlus } from './technicalNotes.js';

/** Uma publicação lida de uma fonte, antes de entrar no feed. */
export interface NewsCandidate {
  /** Chave própria, para publicações que dividem o mesmo link; sem ela, vale `newsId`. */
  readonly id?: string;
  readonly title: string;
  readonly link: string | null;
  readonly source: string;
  readonly category: NewsCategory;
  readonly publishedAt: string | null;
  /** Documentos que a fonte já sabe (a NT da lista do CT-e é do CT-e). */
  readonly documents?: readonly DocumentType[];
  /** O texto da publicação, quando a lista da fonte o traz. */
  readonly summary?: string;
}

/** Tamanho do resumo guardado no feed. */
const SUMMARY_MAX = 400;

/** As NTs cujas datas o aviso muda. Só os avisos dos portais: uma notícia que cita NT não é um. */
const noticeOf = (candidate: NewsCandidate): CitedNoteDTO[] =>
  candidate.category === 'news' && candidate.source.startsWith('Portal')
    ? citedNotes(candidate.title, candidate.summary)
    : [];

/** O que sai do texto inteiro: o resumo cortado, a reforma tributária e as NTs do aviso. */
function textFields(
  candidate: NewsCandidate
): Pick<NewsItemDTO, 'summary' | 'taxReform' | 'dateNotice'> {
  const summary = candidate.summary?.trim();
  const dateNotice = noticeOf(candidate);
  return {
    ...(dateNotice.length > 0 ? { dateNotice } : {}),
    ...(summary
      ? {
          summary:
            summary.length > SUMMARY_MAX
              ? `${summary.slice(0, SUMMARY_MAX - 1).trimEnd()}…`
              : summary,
        }
      : {}),
    ...(isTaxReform(`${candidate.title} ${summary ?? ''} ${candidate.link ?? ''}`)
      ? { taxReform: true }
      : {}),
  };
}

/** Siglas de cada documento como aparecem nos títulos. */
const DOCUMENT_PATTERNS: readonly [DocumentType, RegExp][] = [
  [DocumentType.NFe, /\bNF-?e\b/i],
  [DocumentType.NFCe, /\bNFC-?e\b/i],
  [DocumentType.CTe, /\bCT-?e\b/i],
  [DocumentType.MDFe, /\bMDF-?e\b/i],
  [DocumentType.DCe, /\bDC-?e\b/i],
  [DocumentType.BPe, /\bBP-?e\b/i],
  [DocumentType.NFCom, /\bNFCom\b/i],
  [DocumentType.NF3e, /\bNF3-?e\b/i],
];

/** Documentos citados no texto, na ordem em que o site os apresenta. */
export function detectDocuments(text: string): DocumentType[] {
  return DOCUMENT_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([doc]) => doc);
}

/**
 * Termos que só aparecem quando o assunto é documento fiscal eletrônico: um basta,
 * no título ou no resumo.
 */
const DFE_TERMS =
  /\b(?:NF-?e|NFC-?e|CT-?e|MDF-?e|BP-?e|DC-?e|NF3-?e|NFS-?e|NFCom|DF-?e|nota fiscal|notas fiscais|documentos? fisca(?:l|is)|ENCAT|SINIEF|split payment|CNPJ alfanumérico)\b/i;

/**
 * Termos do entorno (a reforma muda os leiautes de todos os DF-e): valem no título. No
 * resumo, um só é menção de passagem, então são precisos dois diferentes.
 */
const CONTEXT_TERMS = /\b(?:SEFAZ|CONFAZ|SPED|EFD|CBS|IBS|reforma tributária)\b/gi;

/**
 * Notícia sobre o órgão, e não sobre o que muda para quem emite: participação em
 * evento, financiamento do próprio órgão, leilão.
 */
const INSTITUTIONAL =
  /\bparticip\S+ (?:de|do|da|em|no|na) (?:\S+ ){0,2}(?:painel|evento|congresso|fórum|encontro|debate)\b|\b(?:seminário|operação de crédito|leil(?:ão|ões))\b/i;

/**
 * Título que não é de notícia do assunto, sem precisar do texto: curto demais para ser
 * notícia ("Sped", uma página institucional) ou sobre o próprio órgão. Um termo de
 * documento fiscal no título vale mais que isso.
 */
export function isOffTopicTitle(title: string): boolean {
  if (DFE_TERMS.test(title)) return false;
  return title.trim().split(/\s+/).length < 3 || INSTITUTIONAL.test(title);
}

/** Se uma notícia de fonte generalista (Receita, Fazenda, CGIBS) é do assunto do monitor. */
export function isAboutDfe({ title, summary = '' }: { title: string; summary?: string }): boolean {
  if (isOffTopicTitle(title)) return false;
  if (DFE_TERMS.test(`${title} ${summary}`) || title.match(CONTEXT_TERMS)) return true;
  return new Set((summary.match(CONTEXT_TERMS) ?? []).map((term) => term.toLowerCase())).size >= 2;
}

/** As fontes generalistas, que publicam também o que não é do assunto. */
export const GENERAL_SOURCES: readonly string[] = [
  'Receita Federal',
  'Ministério da Fazenda',
  'Comitê Gestor do IBS',
];

/** Título para comparar: sem acento, caixa e espaços repetidos. */
function normalizeTitle(title: string): string {
  return title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Chave estável de uma publicação: a própria, o link normalizado, ou a fonte com o título. */
export function newsId(item: Pick<NewsCandidate, 'id' | 'link' | 'source' | 'title'>): string {
  if (item.id) return item.id;
  return item.link ? normalizeLink(item.link) : `${item.source}|${normalizeTitle(item.title)}`;
}

/** Nome da fonte de uma NT, pelo portal onde ela está publicada. */
function technicalNoteSource(link: string | null): string {
  const host = link ? /^https?:\/\/([^/]+)/i.exec(link)?.[1]?.toLowerCase() : undefined;
  if (host?.endsWith('cte.fazenda.gov.br')) return 'Portal do CT-e';
  if (host?.endsWith('svrs.rs.gov.br')) return 'Portal DF-e do SVRS';
  return 'Portal da NF-e';
}

/**
 * As Notas Técnicas que a coleta de status já mantém (`technical-notes.json`)
 * entram no feed sem nova busca: são a publicação mais importante do mundo
 * SEFAZ e já vêm deduplicadas. As notas gravadas antes da data de publicação
 * existir levam a data do próprio título ("Publicada em 27/10/2026").
 */
export function technicalNotesToNews(notes: readonly TechnicalNoteDTO[]): NewsCandidate[] {
  return notes.map((note) => {
    const document = note.document ?? DocumentType.NFe;
    return {
      title: note.title,
      link: note.link,
      source: technicalNoteSource(note.link),
      category: 'technical-note' as const,
      publishedAt: note.publishedAt ?? publishedAtFromTitle(note.title),
      documents: [document],
    };
  });
}

/** Une as listas de documentos sem repetir, na ordem do site. */
function mergeDocuments(...lists: readonly (readonly DocumentType[])[]): DocumentType[] {
  const all = new Set(lists.flat());
  return DOCUMENT_PATTERNS.map(([doc]) => doc).filter((doc) => all.has(doc));
}

/**
 * Junta o feed conhecido com as publicações desta coleta e devolve o arquivo
 * novo. Função pura.
 *
 * - Dedup pelo link normalizado e, entre fontes, pelo título: a mesma
 *   publicação não aparece duas vezes. As notícias dos órgãos ainda são comparadas
 *   por semelhança do título (`mergeSameNews`), inclusive as que já estavam no feed.
 * - Quem já estava no feed guarda o `firstSeenAt`; a data de publicação é
 *   preenchida se a fonte passou a informá-la.
 * - O que entrou de uma fonte generalista e tem título fora do assunto sai do feed. Só
 *   pelo título: o resumo guardado é cortado, e julgar por ele tiraria uma notícia que
 *   a fonte devolveria como nova na busca seguinte.
 * - O feed sai ordenado da publicação mais recente para a mais antiga e
 *   limitado a `maxItems`: as mais antigas saem primeiro, mas cada categoria
 *   guarda as suas mais recentes (`capFeed`).
 */
export function reconcileNews(
  known: NewsFileDTO,
  candidates: readonly NewsCandidate[],
  now: string,
  maxItems = NEWS_MAX_ITEMS
): NewsFileDTO {
  // Uma NT salva com o link sem o "+" (ver `isLinkWithoutPlus`) passa a usar o
  // link certo, guardando quando apareceu no feed: não volta como novidade.
  const onTopic = known.items.filter(
    (item) => !(GENERAL_SOURCES.includes(item.source) && isOffTopicTitle(item.title))
  );
  const fixedItems = onTopic.map((item) => {
    const fixed = candidates.find(
      (c) => c.title === item.title && isLinkWithoutPlus(item.link, c.link)
    );
    return fixed?.link ? { ...item, id: newsId(fixed), link: fixed.link } : item;
  });
  const byId = new Map<string, NewsItemDTO>(fixedItems.map((item) => [item.id, item]));
  // A mesma publicação vinda de duas fontes tem o mesmo título. Mas NTs de
  // documentos diferentes também podem ter ("Nota Técnica 2026.004 v1.02" sai
  // na lista da NF3e e na da NFCom): o documento entra na chave, senão uma
  // delas sumia do feed.
  // Os avisos de data trocada repetem o título: dois do mesmo dia são o mesmo, e o de
  // outro dia é outro adiamento.
  const titleKey = (title: string, documents: readonly DocumentType[], day: string | null) =>
    `${normalizeTitle(title)}|${[...documents].sort().join(',')}|${day ?? ''}`;
  const titles = new Set(
    fixedItems.map((item) =>
      titleKey(item.title, item.documents, item.dateNotice ? item.publishedAt : null)
    )
  );
  // O SVRS publica o mesmo aviso na página de cada documento, com o mesmo número.
  const byNotice = new Map<string, string>();
  for (const item of fixedItems) {
    const number = svrsNoticeNumber(item.link);
    if (number) byNotice.set(number, item.id);
  }

  for (const candidate of candidates) {
    const notice = svrsNoticeNumber(candidate.link);
    const id = (notice && byNotice.get(notice)) ?? newsId(candidate);
    const cited = noticeOf(candidate);
    const documents = mergeDocuments(
      candidate.documents ?? [],
      detectDocuments(candidate.title),
      cited.map((note) => note.document)
    );
    const existing = byId.get(id);
    if (existing) {
      byId.set(id, {
        ...existing,
        ...textFields(candidate),
        publishedAt: existing.publishedAt ?? candidate.publishedAt,
        documents: mergeDocuments(existing.documents, documents),
      });
      continue;
    }
    const title = titleKey(
      candidate.title,
      documents,
      cited.length > 0 ? candidate.publishedAt : null
    );
    if (titles.has(title)) continue;
    titles.add(title);
    if (notice) byNotice.set(notice, id);
    byId.set(id, {
      id,
      title: candidate.title,
      link: candidate.link,
      source: candidate.source,
      category: candidate.category,
      documents,
      publishedAt: candidate.publishedAt,
      firstSeenAt: now,
      ...textFields(candidate),
    });
  }

  const items = mergeSameNews([...byId.values()]).sort(compareNewsItems);
  return { updatedAt: now, items: capFeed(items, maxItems) };
}

/**
 * Quantas publicações de cada categoria, por fonte, ficam no feed mesmo quando
 * o limite já foi preenchido por outras mais novas.
 */
export const NEWS_MIN_PER_CATEGORY = 10;

/**
 * Corta o feed (já em ordem, da mais recente para a mais antiga) em `maxItems`
 * sem deixar uma categoria sumir: as Notas Técnicas saem às dezenas por ano e,
 * só pela data, ocupavam o feed inteiro, e os Ajustes SINIEF (datados pelo ano
 * do ato) nunca apareciam. Cada categoria guarda, de cada fonte, as suas
 * `NEWS_MIN_PER_CATEGORY` mais recentes: os atos da Receita e do CGIBS, mais
 * novos, também são legislação e, numa reserva só da categoria, tiravam os
 * Ajustes SINIEF de novo. O que sobra do limite vai para as mais novas do feed
 * todo, e quem sai é a mais antiga de uma categoria e fonte com sobra.
 */
export function capFeed(sorted: readonly NewsItemDTO[], maxItems: number): NewsItemDTO[] {
  const items = [...sorted];
  const reserve = (item: NewsItemDTO) => `${item.category}|${item.source}`;
  const perReserve = new Map<string, number>();
  for (const item of items) perReserve.set(reserve(item), (perReserve.get(reserve(item)) ?? 0) + 1);
  for (let i = items.length - 1; i >= 0 && items.length > maxItems; i -= 1) {
    const key = reserve(items[i]!);
    const count = perReserve.get(key) ?? 0;
    if (count > NEWS_MIN_PER_CATEGORY) {
      perReserve.set(key, count - 1);
      items.splice(i, 1);
    }
  }
  return items.slice(0, maxItems);
}

/** Intervalo padrão entre duas atualizações do feed. */
export const DEFAULT_NEWS_REFRESH_MS = 60 * 60 * 1000;

/**
 * Se o feed está velho o bastante para buscar as fontes de novo. A coleta roda
 * a cada 5 minutos, e as fontes publicam algumas vezes por semana: buscar a
 * cada rodada só pesaria nos portais. Um `updatedAt` ilegível ou no futuro
 * conta como velho, para o feed nunca ficar preso.
 */
export function shouldRefreshNews(updatedAt: string, now: number, refreshMs: number): boolean {
  const last = Date.parse(updatedAt);
  if (!Number.isFinite(last) || last > now) return true;
  return now - last >= refreshMs;
}

/**
 * Categorias do feed que viram aviso: os Ajustes SINIEF e os Informes Técnicos
 * do Portal da NF-e. As Notas Técnicas já têm o próprio aviso (`TECHNICAL_NOTE`,
 * na coleta de status), e as notícias da Receita são gerais demais para avisar.
 */
export const NOTIFIED_CATEGORIES: readonly NewsCategory[] = ['legislation', 'technical-report'];

export interface PublicationEvents {
  readonly events: NotificationEventDTO[];
  /** Categorias puladas e por quê, para o log. */
  readonly skipped: { readonly category: NewsCategory; readonly reason: string }[];
}

/**
 * Eventos `OFFICIAL_PUBLICATION` das publicações que entraram no feed nesta
 * leitura (`firstSeenAt` igual ao `updatedAt` do arquivo novo). Função pura.
 *
 * A primeira leitura de uma categoria (nenhuma publicação dela no feed anterior)
 * só semeia, como nas Notas Técnicas: senão a lista inteira do portal viraria
 * uma rajada de avisos. Daí em diante, mais de `MAX_PUBLICATIONS_PER_READ` novas de
 * uma categoria viram um aviso só, resumido.
 */
export function publicationEvents(known: NewsFileDTO, next: NewsFileDTO): PublicationEvents {
  const events: NotificationEventDTO[] = [];
  const skipped: { category: NewsCategory; reason: string }[] = [];
  for (const category of NOTIFIED_CATEGORIES) {
    const fresh = next.items.filter(
      (item) => item.category === category && item.firstSeenAt === next.updatedAt
    );
    if (fresh.length === 0) continue;
    if (!known.items.some((item) => item.category === category)) {
      skipped.push({ category, reason: 'primeira leitura, só semeia' });
      continue;
    }
    if (fresh.length > MAX_PUBLICATIONS_PER_READ) {
      events.push({
        type: 'OFFICIAL_PUBLICATION',
        occurredAt: next.updatedAt,
        payload: {
          category,
          ...burstPayload(fresh, 'publicações novas'),
          documents: mergeDocuments(...fresh.map((item) => item.documents)),
          publishedAt: null,
        },
      });
      continue;
    }
    for (const item of fresh) {
      events.push({
        type: 'OFFICIAL_PUBLICATION',
        occurredAt: next.updatedAt,
        payload: {
          category,
          title: item.title,
          link: item.link,
          documents: item.documents,
          publishedAt: item.publishedAt,
        },
      });
    }
  }
  return { events, skipped };
}
