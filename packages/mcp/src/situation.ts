import type { NewsItem } from './data.js';
import {
  latestChanges,
  latestObligations,
  rolloutDate,
  type Change,
  type Obligation,
} from './changes.js';

/**
 * O que vale para o BP-e numa data: as Notas Técnicas em produção, as só em
 * homologação e as previstas, a obrigatoriedade em vigor e as publicações
 * recentes que podem mudar isso, agrupadas por assunto e da mais forte para a
 * mais fraca. Funções puras: a ferramenta `get_sefaz_situation` só formata.
 */

export type Phase = 'production' | 'homologation' | 'planned' | 'undated';

/**
 * A data da tabela já chegou em `date`. "Implantada" conta como chegada. Uma
 * data só com o mês ("03/2027") não diz o dia: só conta depois que o mês acaba.
 */
export function reached(text: string | null | undefined, date: string): boolean {
  if (/implantad/i.test(text ?? '')) return true;
  const when = rolloutDate(text);
  if (!when) return false;
  return when.length === 7 ? when < date.slice(0, 7) : when <= date;
}

export function phaseOf(change: Change, date: string): Phase {
  const { homologation, production } = change.current;
  if (reached(production, date)) return 'production';
  if (reached(homologation, date)) return 'homologation';
  return rolloutDate(production) ? 'planned' : 'undated';
}

/**
 * A força de uma publicação para dizer o que vale: o ato publicado vence a Nota
 * Técnica e o aviso do portal, que vencem o Informe Técnico, que vence o anúncio
 * (a notícia de um órgão, como a Receita ou o Comitê Gestor). Quanto menor, mais
 * forte. O anúncio diz o que vem, mas só vale quando sai o ato ou o aviso.
 */
export function strength(item: Pick<NewsItem, 'category' | 'source'>): number {
  if (item.category === 'legislation') return 0;
  if (item.category === 'technical-note' || /SVRS/.test(item.source)) return 1;
  if (item.category === 'technical-report') return 2;
  return 3;
}

export const STRENGTH_LABEL = [
  'ato publicado',
  'Nota Técnica ou aviso do portal',
  'Informe Técnico',
  'anúncio',
] as const;

/** O número da NT citada no título ("2026.004", "2026_004"), que junta o assunto. */
export function topicOf(title: string): string | null {
  const m = /(20\d{2})[._](\d{3})/.exec(title);
  return m ? `NT ${m[1]}.${m[2]}` : null;
}

export const dateOf = (item: NewsItem): string => item.publishedAt ?? item.firstSeenAt.slice(0, 10);

/** Fala de adiar ou prorrogar um prazo. */
const POSTPONES = /\badia|\badiad|\badiament|prorrog|posterg/i;

export interface Topic {
  /** "NT 2026.004", ou `null` para o que não cita uma NT. */
  readonly topic: string | null;
  readonly items: readonly NewsItem[];
}

export interface Situation {
  readonly date: string;
  readonly production: readonly Change[];
  readonly homologation: readonly Change[];
  readonly planned: readonly Change[];
  readonly undated: readonly Change[];
  /** Obrigatoriedade já em vigor na data. */
  readonly obligations: readonly Obligation[];
  /** Obrigatoriedade que ainda vem depois da data. */
  readonly upcoming: readonly Obligation[];
  /** As publicações recentes do documento ou da reforma, por assunto. */
  readonly topics: readonly Topic[];
  /**
   * Anúncio ou notícia de adiamento mais novo que o último ato: o que a norma diz
   * pode já não ser o que vai valer.
   */
  readonly conflicts: readonly NewsItem[];
}

/**
 * A situação de `document` em `date`, olhando as publicações de `since` em
 * diante para os sinais recentes.
 */
export function situation(
  items: readonly NewsItem[],
  document: string,
  date: string,
  since: string
): Situation {
  const changes = latestChanges(items).filter((c) => c.document === document);
  const by = (phase: Phase) => changes.filter((c) => phaseOf(c, date) === phase);
  const obligations = document === 'BPe' ? latestObligations(items) : [];

  const recent = items
    .filter((i) => dateOf(i) >= since)
    .filter((i) => i.documents.includes(document) || i.taxReform === true)
    .sort((a, b) => strength(a) - strength(b) || dateOf(b).localeCompare(dateOf(a)));
  const groups = new Map<string | null, NewsItem[]>();
  for (const item of recent) {
    const key = topicOf(item.title);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  // Os assuntos com NT primeiro, pela publicação mais forte de cada um; o resto no fim.
  const topics = [...groups.entries()]
    .map(([topic, list]) => ({ topic, items: list }))
    .sort((a, b) =>
      a.topic === null ? 1 : b.topic === null ? -1 : strength(a.items[0]!) - strength(b.items[0]!)
    );

  const lastAct = recent
    .filter((i) => i.category === 'legislation')
    .map(dateOf)
    .sort()
    .at(-1);
  const conflicts = recent.filter(
    (i) =>
      i.category !== 'legislation' &&
      POSTPONES.test(`${i.title} ${i.summary ?? ''}`) &&
      (!lastAct || dateOf(i) > lastAct)
  );

  return {
    date,
    production: by('production'),
    homologation: by('homologation'),
    planned: by('planned'),
    undated: by('undated'),
    obligations: obligations.filter((o) => o.date <= date),
    upcoming: obligations.filter((o) => o.date > date),
    topics,
    conflicts,
  };
}
