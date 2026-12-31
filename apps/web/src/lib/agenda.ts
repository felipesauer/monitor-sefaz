import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import {
  agendaDocumentLabel,
  agendaNotes,
  compareAgendaEntries,
  DocumentType,
  exactRolloutDate,
  newsSortKey,
  NOTE_DATES_MAX_AGE_MS,
  noteEntries,
  rolloutDates,
  type AgendaEntry,
  type AgendaNote,
  type AgendaPart,
} from '@monitor-sefaz/contracts/lite';
import { bpeObligations, type Obligation } from './bpe.js';
import { joinList } from './list.js';
import { MONTH_NAMES } from './months.js';

/**
 * A agenda: o que vai mudar em cada documento, pelas datas que as próprias Notas Técnicas
 * trazem na tabela "Histórico de atualizações". Nenhuma data é deduzida: a célula sem data
 * ou com mais de uma fica de fora da lista e a NT aparece entre as sem data. A leitura das
 * datas está no `@monitor-sefaz/contracts`, que a coleta usa nos lembretes.
 */

export {
  AGENDA_KIND_LABEL,
  agendaNotes,
  noteEntries,
  type AgendaEntry,
  type AgendaKind,
  type AgendaNote,
  type AgendaPart,
} from '@monitor-sefaz/contracts/lite';

/** Por que uma NT está sem data lida. */
export type UnreadReason = 'queued' | 'failed' | 'no-table' | 'ambiguous';

export interface Agenda {
  readonly production: readonly AgendaEntry[];
  readonly homologation: readonly AgendaEntry[];
  /** Sem data adiante na tabela, mas com aviso recente do portal que muda as datas. */
  readonly noticed: readonly AgendaNote[];
  /** A própria NT diz "implementação futura". */
  readonly undated: readonly AgendaNote[];
  readonly unread: readonly { note: AgendaNote; reason: UnreadReason }[];
  /** Emissão obrigatória do BP-e com data adiante. */
  readonly obligations: readonly Obligation[];
  /** Quando saiu a leitura de datas mais nova (ISO); `null` sem nenhuma registrada. */
  readonly readAt: string | null;
}

/** Os documentos do filtro, com o nome que a agenda dá a cada um. */
export const AGENDA_DOCUMENTS: readonly { value: DocumentType; label: string }[] = [
  DocumentType.NFe,
  DocumentType.CTe,
  DocumentType.MDFe,
  DocumentType.DCe,
  DocumentType.BPe,
  DocumentType.NFCom,
  DocumentType.NF3e,
].map((value) => ({ value, label: agendaDocumentLabel(value) }));

/** Um aviso mais velho que isto, com a data da NT já passada, não é mais novidade. */
const NOTICE_DAYS = 60;

/** Se a data ainda não passou; só com o mês, enquanto o mês não acabar. */
const isAhead = (date: string, today: string): boolean => date >= today.slice(0, date.length);

/**
 * A célula parece ter uma data que ainda importa, mas não dá para dizer qual: traz duas,
 * com uma adiante, ou é a da versão atual e está mal escrita ("31/10//2025").
 */
function isUnclear(text: string | null, current: boolean, today: string): boolean {
  if (text === null || exactRolloutDate(text) !== null) return false;
  const dates = rolloutDates(text);
  return dates.length > 0
    ? dates.some((date) => isAhead(date, today))
    : current && /\d\/\d/.test(text);
}

function unreadReason({ item }: AgendaNote, today: string): UnreadReason | null {
  const rows = item.rollout;
  if (!rows) return item.noteAttempts ? 'failed' : 'queued';
  if (rows.length === 0) return 'no-table';
  return rows.some((row, i) =>
    [row.homologation, row.production].some((c) => isUnclear(c, i === rows.length - 1, today))
  )
    ? 'ambiguous'
    : null;
}

/** A agenda a partir de `today` (`AAAA-MM-DD`), de um documento ou de todos. */
export function buildAgenda(
  items: readonly NewsItemDTO[],
  today: string,
  document: DocumentType | 'ALL' = 'ALL'
): Agenda {
  const since = daysBefore(today, NOTE_DATES_MAX_AGE_MS / DAY_MS);
  const noticeSince = daysBefore(today, NOTICE_DAYS);
  const notes = agendaNotes(items).filter(
    ({ item }) => document === 'ALL' || item.documents.includes(document)
  );
  const upcoming: AgendaEntry[] = [];
  const noticed: AgendaNote[] = [];
  const undated: AgendaNote[] = [];
  const unread: { note: AgendaNote; reason: UnreadReason }[] = [];
  for (const note of notes) {
    const ahead = noteEntries(note).filter((e) => isAhead(e.date, today));
    upcoming.push(...ahead);
    const last = note.item.rollout?.at(-1);
    const reason = unreadReason(note, today);
    if (last && ahead.length === 0 && note.notice && newsSortKey(note.notice) >= noticeSince) {
      noticed.push(note);
    } else if (reason) {
      // A NT antiga nunca entra na fila de leitura: não é uma data que falta.
      if (newsSortKey(note.item) >= since) unread.push({ note, reason });
    } else if (ahead.length === 0 && /futur/i.test(`${last?.homologation} ${last?.production}`)) {
      undated.push(note);
    }
  }
  upcoming.sort(compareAgendaEntries);
  return {
    production: upcoming.filter((e) => e.kind === 'production'),
    homologation: upcoming.filter((e) => e.kind === 'homologation'),
    noticed,
    undated,
    unread,
    obligations:
      document === 'ALL' || document === DocumentType.BPe
        ? bpeObligations(items).filter((o) => isAhead(o.date, today))
        : [],
    readAt: notes.reduce<string | null>(
      (latest, { item }) =>
        item.rolloutReadAt && item.rolloutReadAt > (latest ?? '') ? item.rolloutReadAt : latest,
      null
    ),
  };
}

const DAY_MS = 86_400_000;

export const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(day) - days * DAY_MS).toISOString().slice(0, 10);

/** "14/12/2026", "até 14/12/2026" ou "março de 2027". */
export function agendaDateLabel({ date, until }: Pick<AgendaEntry, 'date' | 'until'>): string {
  const [y, m, d] = date.split('-');
  const label = d ? `${d}/${m}/${y}` : `${MONTH_NAMES[Number(m) - 1]} de ${y}`;
  return until ? `até ${label}` : label;
}

/** Quanto falta: "hoje", "amanhã", "em 12 dias"; só com o mês, `null`. */
export function daysUntilLabel(date: string, today: string): string | null {
  if (date.length !== 10) return null;
  const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
  if (days === 0) return 'hoje';
  return days === 1 ? 'amanhã' : `em ${days} dias`;
}

/** "1.00 e 1.01": as versões das linhas que trazem a data. */
const partVersions = (parts: readonly AgendaPart[]): string =>
  joinList([...new Set(parts.map((p) => p.version))]);

/**
 * A data é de uma linha de versão anterior. Pode ser de uma parte da NT que não mudou, ou uma
 * que a versão nova trocou: a tabela não diz qual, então quem mostra a data avisa.
 */
export const olderDateText = ({ parts }: Pick<AgendaEntry, 'parts'>): string =>
  `Data da linha da versão ${partVersions(parts)}, que a tabela da versão atual mantém.`;

/** O mesmo aviso, curto, para o título do calendário e do RSS. */
export const olderDateTag = ({ parts }: Pick<AgendaEntry, 'parts'>): string =>
  ` (data da versão ${partVersions(parts)})`;

/** O que muda na data, para o RSS e o calendário: "v1.00: regra NB01-30; v1.02". */
export function partsText(parts: readonly AgendaPart[]): string {
  return parts.map((p) => `v${p.version}${p.scope ? `: ${p.scope}` : ''}`).join('; ');
}
