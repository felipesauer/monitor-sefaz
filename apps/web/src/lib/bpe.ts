import type { NewsItemDTO, RolloutRowDTO } from '@monitor-sefaz/contracts';
import { DocumentType } from '@monitor-sefaz/contracts/lite';

/** O que é do BP-e: as publicações dele no feed e o cronograma das Notas Técnicas. */

export const isBpe = (item: Pick<NewsItemDTO, 'documents'>): boolean =>
  item.documents.includes(DocumentType.BPe);

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * A data como a NT a escreve ("14/12/2026", "04 maio 2026" ou só "03/2027") em
 * `AAAA-MM-DD`, ou `AAAA-MM` quando ela só diz o mês. Texto sem data
 * ("Implantada", "Implementação futura") dá `null`.
 */
export function rolloutDate(text: string | null): string | null {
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

/**
 * `upcoming`: data adiante; `today`: é hoje; `live`: já passou ou implantada;
 * `undated`: sem data marcada.
 */
export type RolloutPhase = 'upcoming' | 'today' | 'live' | 'undated';

export function rolloutPhase(production: string | null, today: string): RolloutPhase {
  const date = rolloutDate(production);
  if (date === today) return 'today';
  // Só o mês: o dia não foi dito, então segue "adiante" até o mês acabar.
  if (date)
    return date.length === 7
      ? date >= today.slice(0, 7)
        ? 'upcoming'
        : 'live'
      : date > today
        ? 'upcoming'
        : 'live';
  return /implantad/i.test(production ?? '') ? 'live' : 'undated';
}

export interface BpeNote {
  readonly item: NewsItemDTO;
  /** "2026.006". */
  readonly number: string;
  readonly version: string;
  /** A linha da versão vigente. */
  readonly current: RolloutRowDTO;
  /** As outras linhas da tabela da NT, da mais nova para a mais antiga. */
  readonly others: readonly RolloutRowDTO[];
  readonly phase: RolloutPhase;
}

export interface Obligation {
  readonly what: string;
  readonly date: string;
  readonly item: NewsItemDTO;
}

/** As datas de emissão obrigatória em vigor: do mesmo assunto, vale o ato mais novo. */
export function bpeObligations(items: readonly NewsItemDTO[]): Obligation[] {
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

const noteNumber = (title: string): string | null => {
  const m = /(20\d{2})[._](\d{3})/.exec(title);
  return m ? `${m[1]}.${m[2]}` : null;
};

/** "_v1.14a -" → "1.14a"; "v.1.01" → "1.01". */
const noteVersion = (title: string): string =>
  /v\.?\s?(\d+\.\d{2}\s?[a-z]?)\b/i.exec(title)?.[1]?.replace(/\s/g, '') ?? '';

const PHASE_ORDER: Record<RolloutPhase, number> = { today: 0, upcoming: 1, undated: 2, live: 3 };

/**
 * Cada Nota Técnica do BP-e na versão mais nova, com o cronograma dela: as que
 * ainda vão entrar em produção primeiro (a mais próxima no topo), depois as sem
 * data e as que já entraram (a mais recente no topo). As versões antigas da
 * mesma NT ficam de fora: a data delas já foi trocada.
 */
export function bpeSchedule(items: readonly NewsItemDTO[], today: string): BpeNote[] {
  const latest = new Map<string, BpeNote>();
  for (const item of items) {
    const number = noteNumber(item.title);
    const rows = item.rollout ?? [];
    const current = rows.at(-1);
    if (!isBpe(item) || item.category !== 'technical-note' || !number || !current) continue;
    const version = noteVersion(item.title);
    const known = latest.get(number);
    if (known && known.version.localeCompare(version, 'en', { numeric: true }) >= 0) continue;
    latest.set(number, {
      item,
      number,
      version,
      current,
      others: rows.slice(0, -1).reverse(),
      phase: rolloutPhase(current.production, today),
    });
  }
  const date = (note: BpeNote) => rolloutDate(note.current.production) ?? '';
  return [...latest.values()].sort(
    (a, b) =>
      PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] ||
      (a.phase === 'upcoming' ? date(a).localeCompare(date(b)) : date(b).localeCompare(date(a))) ||
      b.number.localeCompare(a.number)
  );
}
