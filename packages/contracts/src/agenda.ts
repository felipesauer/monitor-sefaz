import { DOC_LABEL, DocumentType } from '@monitor-sefaz/catalog';
import type { NewsItemDTO } from './news.js';
import { newsSortKey } from './news-item.js';
import { MONTH_ABBREVIATIONS } from './months.js';
import { latestNotes, noteKey, noteNumber, noteVersion } from './note-versions.js';

/**
 * A agenda das Notas Técnicas: as datas de homologação e de produção que a própria NT traz na
 * tabela "Histórico de atualizações" (`rollout` do `news.json`). Nenhuma data é deduzida: a
 * célula sem data ou com mais de uma não dá data. O site monta a página com isto, e a coleta,
 * os lembretes.
 */

export type AgendaKind = 'homologation' | 'production';

export const AGENDA_KIND_LABEL: Record<AgendaKind, string> = {
  homologation: 'Homologação',
  production: 'Produção',
};

/** O que a tabela diz de uma linha: a versão e, quando ela separa, o que muda. */
export interface AgendaPart {
  readonly version: string;
  readonly scope: string | null;
}

export interface AgendaNote {
  readonly item: NewsItemDTO;
  /** O que identifica a NT entre versões (ver `noteKey`). */
  readonly key: string;
  /** "NF-e e NFC-e, NT 2025.002"; sem número, o título. */
  readonly name: string;
  readonly version: string;
  /** O aviso mais novo do portal que mexe nas datas desta NT, saído depois dela. */
  readonly notice: NewsItemDTO | null;
}

/** Uma data de uma NT num ambiente, com as linhas da tabela que a trazem. */
export interface AgendaEntry {
  readonly note: AgendaNote;
  readonly kind: AgendaKind;
  /** `AAAA-MM-DD`, ou `AAAA-MM` quando a NT só diz o mês. */
  readonly date: string;
  /** A tabela diz "até" a data. */
  readonly until: boolean;
  readonly parts: readonly AgendaPart[];
  /** Só linhas de versões anteriores trazem a data: a NT já foi republicada depois. */
  readonly older: boolean;
}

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
  const month = named ? MONTH_ABBREVIATIONS.indexOf(named[2]!.toLowerCase()) + 1 : 0;
  if (named && month > 0) {
    return `${named[3]}-${String(month).padStart(2, '0')}-${named[1]!.padStart(2, '0')}`;
  }
  const monthOnly = /(?<!\d)(\d{1,2})\/(\d{4})/.exec(text);
  return monthOnly ? `${monthOnly[2]}-${monthOnly[1]!.padStart(2, '0')}` : null;
}

const DATES = /(?:\d{1,2}\/)?\d{1,2}\/\d{4}|\d{1,2} (?:de )?\p{L}{3,} (?:de )?\d{4}/gu;

const isRealDate = (date: string): boolean => {
  const [y, m, d = 1] = date.split('-').map(Number);
  const real = new Date(Date.UTC(y!, m! - 1, d));
  return real.getUTCMonth() === m! - 1 && real.getUTCDate() === d;
};

/** As datas diferentes de uma célula da tabela, como `rolloutDate` as escreve. */
export const rolloutDates = (text: string | null): string[] => [
  ...new Set((text?.match(DATES) ?? []).flatMap((m) => rolloutDate(m) ?? [])),
];

/** A data da célula, só quando há uma e ela existe no calendário. */
export function exactRolloutDate(text: string | null): string | null {
  const dates = rolloutDates(text);
  return dates.length === 1 && isRealDate(dates[0]!) ? dates[0]! : null;
}

/**
 * O nome do documento na agenda. A NFC-e não tem linha própria: as Notas Técnicas dela saem
 * na lista da NF-e e valem para as duas.
 */
export const agendaDocumentLabel = (document: DocumentType): string =>
  document === DocumentType.NFe ? 'NF-e e NFC-e' : (DOC_LABEL[document] ?? document);

/** O aviso mais novo que muda datas da NT e saiu depois dela (ou no mesmo dia). */
function laterNotice(item: NewsItemDTO, notices: readonly NewsItemDTO[]): NewsItemDTO | null {
  const number = noteNumber(item.title);
  if (!number) return null;
  const since = newsSortKey(item);
  return (
    notices
      .filter(
        (n) =>
          newsSortKey(n) >= since &&
          n.dateNotice!.some((c) => c.number === number && item.documents.includes(c.document))
      )
      .sort((a, b) => newsSortKey(b).localeCompare(newsSortKey(a)))[0] ?? null
  );
}

/** As Notas Técnicas na versão mais nova, com o aviso posterior de cada uma. */
export function agendaNotes(items: readonly NewsItemDTO[]): AgendaNote[] {
  const notices = items.filter((i) => i.dateNotice?.length);
  return latestNotes(items).map((item) => {
    const number = noteNumber(item.title);
    const documents = item.documents.map(agendaDocumentLabel).join(', ');
    return {
      item,
      key: noteKey(item),
      name: number ? `${documents ? `${documents}, ` : ''}NT ${number}` : item.title,
      version: noteVersion(item.title),
      notice: laterNotice(item, notices),
    };
  });
}

const plain = (version: string): string => version.replace(/\s/g, '').toLowerCase();

/** Todas as datas de uma NT, as passadas também, da mais próxima para a mais distante. */
export function noteEntries(note: AgendaNote): AgendaEntry[] {
  const entries = new Map<string, AgendaEntry & { parts: AgendaPart[] }>();
  const current = plain(note.version);
  for (const row of note.item.rollout ?? []) {
    const part = { version: row.version, scope: row.scope };
    const older = current !== '' && plain(row.version) !== current;
    for (const kind of ['homologation', 'production'] as const) {
      const date = exactRolloutDate(row[kind]);
      if (!date) continue;
      const key = `${kind}|${date}`;
      const known = entries.get(key);
      entries.set(key, {
        note,
        kind,
        date,
        until: (known?.until ?? true) && /^at[ée](?!\p{L})/iu.test(row[kind]!),
        parts: [...(known?.parts ?? []), part],
        older: (known?.older ?? true) && older,
      });
    }
  }
  return [...entries.values()].sort(compareAgendaEntries);
}

/** Pela data e, no mesmo dia, pelo nome da NT. */
export const compareAgendaEntries = (a: AgendaEntry, b: AgendaEntry): number =>
  a.date.localeCompare(b.date) || a.note.name.localeCompare(b.note.name, 'pt-BR');
