import type { NewsItem } from './data.js';
import { laterNotice, noteFor, noteVersion, noticeLine, rowDates } from './changes.js';
import { fold } from './labels.js';

/**
 * A linha do tempo de um assunto: o que cada fonte publicou e quando, agrupado
 * pela Nota Técnica citada no título. Não diz o que está em vigor nem qual fonte
 * prevalece: isso fica com quem lê as publicações.
 */

/** Os números das NTs citadas num texto ("2026.004", "2026_004"), sem repetir. */
export function notesIn(text: string): string[] {
  return [
    ...new Set([...text.matchAll(/(20\d{2})[._](\d{3})(?!\d)/g)].map((m) => `${m[1]}.${m[2]}`)),
  ];
}

/**
 * As NTs que a publicação cita para um documento: no título, no resumo ou na lista do
 * aviso de datas, que vem do texto inteiro (o resumo é cortado).
 */
export function citedIn(item: NewsItem, document: string): string[] {
  const listed = (item.dateNotice ?? [])
    .filter((c) => noteFor({ ...item, documents: [c.document] }, document))
    .map((c) => c.number);
  return [...notesIn(`${item.title} ${item.summary ?? ''}`), ...listed];
}

/** Todas as palavras aparecem na publicação, sem diferenciar acento. */
export function hasWords(item: NewsItem, words: readonly string[]): boolean {
  const body = fold([item.title, item.summary ?? '', ...(item.note?.changes ?? [])].join(' '));
  return words.every((word) => body.includes(word));
}

/** O dia da publicação ou, sem ele, o dia em que o monitor a viu. */
export const dateOf = (item: NewsItem): string => item.publishedAt ?? item.firstSeenAt.slice(0, 10);

export function kindOf(item: Pick<NewsItem, 'category' | 'source'>): string {
  if (item.category === 'legislation') return 'ato';
  if (item.category === 'technical-note') return 'Nota Técnica';
  if (item.category === 'technical-report') return 'Informe Técnico';
  return item.source.startsWith('Portal') ? 'aviso do portal' : 'notícia';
}

/** Quantas linhas da tabela de uma NT entram na resposta (a da NT 2025.002 da NF-e tem 27). */
const MAX_ROWS = 8;

/**
 * As datas que a própria publicação traz, cada uma com a origem: a tabela da NT
 * ou o ato que fixa a emissão obrigatória. O aviso posterior que mexe nas datas da NT vem
 * junto, para a data da tabela não passar por certa.
 */
export function statedDates(item: NewsItem, items: readonly NewsItem[]): string[] {
  const rows = item.rollout ?? [];
  const notice = rows.length > 0 ? laterNotice(item, items) : null;
  const table = `pela tabela da NT ${notesIn(item.title)[0] ?? ''} v${noteVersion(item.title)}`;
  // A última linha é a da versão atual; as outras só contam quando são uma parte com data própria.
  const dated = rows.filter((row, i) => row.scope || i === rows.length - 1);
  const more = dated.length - MAX_ROWS;
  return [
    ...(more > 0 ? [`a tabela da NT tem mais ${more} linhas, de versões anteriores`] : []),
    ...dated
      .slice(-MAX_ROWS)
      .map((row) => `${row.scope ? `${row.scope}: ` : ''}${rowDates(row)}, ${table}`),
    ...(notice ? [noticeLine(notice)] : []),
    ...(item.deadlines ?? []).map(
      (d) =>
        `emissão obrigatória, ${d.what}: ${d.date.split('-').reverse().join('/')}, por este ato`
    ),
  ];
}

/**
 * As Notas Técnicas sem a tabela de datas lida: "NT 2026.004 v1.02", ou o título quando
 * ele não traz o número. Fora do BP-e só a versão mais nova é lida: a versão trocada não
 * conta como falta.
 */
export function notesWithoutDates(items: readonly NewsItem[], all: readonly NewsItem[]): string[] {
  const names = items
    .filter((n) => n.category === 'technical-note' && !n.rollout?.length && !isReplaced(n, all))
    .map((n) => {
      const number = notesIn(n.title)[0];
      const version = noteVersion(n.title);
      return number ? `NT ${number}${version ? ` v${version}` : ''}` : `"${n.title.slice(0, 80)}"`;
    });
  return [...new Set(names)];
}

/** Há no feed uma versão mais nova da mesma NT, e o documento não é o BP-e. */
function isReplaced(item: NewsItem, all: readonly NewsItem[]): boolean {
  const number = notesIn(item.title)[0];
  const version = noteVersion(item.title);
  if (!number || !version || item.documents.includes('BPe')) return false;
  return all.some(
    (n) =>
      n.category === 'technical-note' &&
      n.documents[0] === item.documents[0] &&
      notesIn(n.title)[0] === number &&
      noteVersion(n.title).localeCompare(version, 'en', { numeric: true }) > 0
  );
}

export interface Topic {
  /** "2026.004", ou `null` para o que não cita uma NT no título. */
  readonly note: string | null;
  /** Da mais antiga para a mais recente. */
  readonly items: readonly NewsItem[];
}

/**
 * Agrupa pela NT do título. Quem cita duas entra nas duas. O corpo não serve para
 * agrupar: um aviso do SVRS lista também as NTs dos outros documentos, e o número
 * se repete entre eles (há uma NT 2026.004 do BP-e e outra do CT-e).
 */
export function timeline(items: readonly NewsItem[], note: string | null): Topic[] {
  const groups = new Map<string | null, NewsItem[]>();
  for (const item of [...items].sort((a, b) => dateOf(a).localeCompare(dateOf(b)))) {
    const cited = notesIn(item.title).filter((n) => !note || n === note);
    for (const key of cited.length > 0 ? cited : [null]) {
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
  }
  const last = (t: Topic) => dateOf(t.items.at(-1)!);
  return [...groups]
    .map(([key, list]) => ({ note: key, items: list }))
    .sort((a, b) => (a.note === null ? 1 : b.note === null ? -1 : last(b).localeCompare(last(a))));
}
