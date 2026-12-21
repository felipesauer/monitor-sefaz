import type { NewsItem, RolloutRow } from './data.js';
import { docLabel } from './labels.js';

/** As mudanças previstas: as Notas Técnicas com o prazo e o que cada uma mexe. */

export const IMPACT_LABEL = {
  event: 'evento',
  layout: 'campos do XML',
  validation: 'validação',
  tax: 'imposto ou valor',
} as const;

export type Impact = keyof typeof IMPACT_LABEL;

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * A data como a NT escreve ("14/12/2026", "04 maio 2026" ou só "03/2027") em
 * `AAAA-MM-DD`, ou `AAAA-MM` quando ela só diz o mês. Sem data, `null`. É a mesma
 * regra do site (`apps/web/src/lib/bpe.ts`), repetida para não ter dependências.
 */
export function rolloutDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const full = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (full) return `${full[3]}-${full[2]!.padStart(2, '0')}-${full[1]!.padStart(2, '0')}`;
  const named = /(\d{1,2}) (?:de )?(\p{L}{3})\p{L}* (?:de )?(\d{4})/u.exec(text);
  const month = named ? MONTHS.indexOf(named[2]!.toLowerCase()) + 1 : 0;
  if (named && month > 0) {
    return `${named[3]}-${String(month).padStart(2, '0')}-${named[1]!.padStart(2, '0')}`;
  }
  const monthOnly = /(?<!\d)(\d{1,2})\/(\d{4})/.exec(text);
  return monthOnly ? `${monthOnly[2]}-${monthOnly[1]!.padStart(2, '0')}` : null;
}

/** `AAAA-MM-DD` em Brasília (UTC-3 fixo desde 2019). */
export const dayOf = (ms: number): string =>
  new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);

/** A data cai entre `from` e `to`; a que só diz o mês conta se o mês toca o período. */
export function within(date: string | null, from: string, to: string): boolean {
  if (!date) return false;
  const size = date.length;
  return date >= from.slice(0, size) && date <= to.slice(0, size);
}

export interface Change {
  readonly item: NewsItem;
  readonly document: string;
  /** "2026.006". */
  readonly number: string;
  readonly version: string;
  readonly current: RolloutRow;
  /** As outras linhas da tabela: partes da mesma NT com outra data. */
  readonly others: readonly RolloutRow[];
}

const noteNumber = (title: string): string | null => {
  const m = /(20\d{2})[._](\d{3})/.exec(title);
  return m ? `${m[1]}.${m[2]}` : null;
};

export const noteVersion = (title: string): string =>
  /v\.?\s?(\d+\.\d{2}\s?[a-z]?)\b/i.exec(title)?.[1]?.replace(/\s/g, '') ?? '';

/** Cada Nota Técnica com prazo lido, só na versão mais nova: a antiga teve a data trocada. */
export function latestChanges(items: readonly NewsItem[]): Change[] {
  const latest = new Map<string, Change>();
  for (const item of items) {
    const number = noteNumber(item.title);
    const rows = item.rollout ?? [];
    const current = rows.at(-1);
    const document = item.documents[0];
    if (item.category !== 'technical-note' || !number || !current || !document) continue;
    const key = `${document}|${number}`;
    const version = noteVersion(item.title);
    const known = latest.get(key);
    if (known && known.version.localeCompare(version, 'en', { numeric: true }) >= 0) continue;
    latest.set(key, { item, document, number, version, current, others: rows.slice(0, -1) });
  }
  return [...latest.values()];
}

export interface Obligation {
  readonly what: string;
  readonly date: string;
  readonly item: NewsItem;
}

/** As datas de obrigatoriedade em vigor: quando dois atos tratam do mesmo, vale o mais novo. */
export function latestObligations(items: readonly NewsItem[]): Obligation[] {
  const latest = new Map<string, Obligation>();
  for (const item of items) {
    for (const { what, date } of item.deadlines ?? []) {
      const known = latest.get(what);
      if (known && (known.item.publishedAt ?? '') >= (item.publishedAt ?? '')) continue;
      latest.set(what, { what, date, item });
    }
  }
  return [...latest.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export const rowDates = (row: RolloutRow): string =>
  `homologação: ${row.homologation ?? 'sem data'}; produção: ${row.production ?? 'sem data'}`;

const MAX_CHANGES = 6;
const MAX_RULES = 5;

/** Uma NT em texto. `full` traz todas as mudanças, rejeições e datas; sem ele, o resumo. */
export function describeChange(change: Change, full: boolean): string[] {
  const { item, document, number, version, current, others } = change;
  const note = item.note;
  const lines = [`- NT ${number} v${version} (${docLabel(document)}), ${rowDates(current)}`];
  if (note) {
    if (note.impact.length > 0) {
      lines.push(`  Mexe em: ${note.impact.map((i) => IMPACT_LABEL[i] ?? i).join(', ')}`);
    }
    const changes = full ? note.changes : note.changes.slice(-MAX_CHANGES);
    if (changes.length > 0) lines.push(`  O que muda: ${changes.join('; ')}`);
    if (note.events.length > 0) {
      lines.push(`  Eventos: ${note.events.map((e) => `${e.code} ${e.name}`).join('; ')}`);
    }
    if (note.rules.length > 0) {
      // A NT repete rejeições antigas (249, 636…); as de código mais alto são as novas.
      const byCode = [...note.rules].sort((a, b) => Number(b.cStat) - Number(a.cStat));
      const rules = full ? byCode : byCode.slice(0, MAX_RULES);
      const more = note.rules.length - rules.length;
      lines.push(
        `  Rejeições citadas: ${rules.map((r) => `${r.cStat} ${r.message}`).join('; ')}` +
          (more > 0 ? `; e mais ${more} (peça com note: "${number}")` : '')
      );
    }
  }
  // Partes com outra data mudam a resposta de "quando": saem sempre que têm escopo.
  const parts = full ? others : others.filter((row) => row.scope);
  for (const row of parts) {
    lines.push(
      `  Também na NT: v${row.version}${row.scope ? ` ${row.scope}` : ''}, ${rowDates(row)}`
    );
  }
  lines.push(
    `  Publicada em ${item.publishedAt ?? item.firstSeenAt.slice(0, 10)}${item.link ? `: ${item.link}` : ''}`
  );
  return lines;
}

/** O que vai em `structuredContent`: o mesmo do texto, sem repetir campos do feed. */
export function changeData(change: Change): Record<string, unknown> {
  return {
    note: change.number,
    version: change.version,
    document: change.document,
    homologation: change.current.homologation,
    production: change.current.production,
    impact: change.item.note?.impact ?? [],
    link: change.item.link,
  };
}
