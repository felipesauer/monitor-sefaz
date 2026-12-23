import type { NewsItem } from './data.js';
import { noteVersion, rowDates } from './changes.js';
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

/**
 * As datas que a própria publicação traz, cada uma com a origem: a tabela da NT
 * ou o ato que fixa a emissão obrigatória.
 */
export function statedDates(item: NewsItem): string[] {
  const rows = item.rollout ?? [];
  const table = `pela tabela da NT ${notesIn(item.title)[0] ?? ''} v${noteVersion(item.title)}`;
  return [
    // A última linha é a da versão atual; as outras só contam quando são uma parte com data própria.
    ...rows
      .filter((row, i) => row.scope || i === rows.length - 1)
      .map((row) => `${row.scope ? `${row.scope}: ` : ''}${rowDates(row)}, ${table}`),
    ...(item.deadlines ?? []).map(
      (d) =>
        `emissão obrigatória, ${d.what}: ${d.date.split('-').reverse().join('/')}, por este ato`
    ),
  ];
}

/**
 * As Notas Técnicas sem a tabela de datas lida: "NT 2026.004 v1.02", ou o título quando
 * ele não traz o número.
 */
export function notesWithoutDates(items: readonly NewsItem[]): string[] {
  const names = items
    .filter((n) => n.category === 'technical-note' && !n.rollout?.length)
    .map((n) => {
      const number = notesIn(n.title)[0];
      const version = noteVersion(n.title);
      return number ? `NT ${number}${version ? ` v${version}` : ''}` : `"${n.title.slice(0, 80)}"`;
    });
  return [...new Set(names)];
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
