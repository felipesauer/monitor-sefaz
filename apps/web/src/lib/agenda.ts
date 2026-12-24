import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import {
  DocumentType,
  latestNotes,
  newsSortKey,
  NOTE_DATES_MAX_AGE_MS,
  noteKey,
  noteNumber,
  noteVersion,
} from '@monitor-sefaz/contracts/lite';
import { bpeObligations, rolloutDate, type Obligation } from './bpe.js';
import { DOC_LABEL } from './labels.js';

/**
 * A agenda: o que vai mudar em cada documento, pelas datas que as próprias Notas Técnicas
 * trazem na tabela "Histórico de atualizações". Nenhuma data é deduzida: a célula sem data
 * ou com mais de uma fica de fora da lista e a NT aparece entre as sem data.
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

/**
 * Os documentos do filtro. A NFC-e não tem linha própria: as Notas Técnicas dela saem na
 * lista da NF-e e valem para as duas.
 */
export const AGENDA_DOCUMENTS: readonly { value: DocumentType; label: string }[] = [
  { value: DocumentType.NFe, label: 'NF-e e NFC-e' },
  { value: DocumentType.CTe, label: DOC_LABEL.CTe! },
  { value: DocumentType.MDFe, label: DOC_LABEL.MDFe! },
  { value: DocumentType.DCe, label: DOC_LABEL.DCe! },
  { value: DocumentType.BPe, label: DOC_LABEL.BPe! },
  { value: DocumentType.NFCom, label: DOC_LABEL.NFCom! },
  { value: DocumentType.NF3e, label: DOC_LABEL.NF3e! },
];

/** Um aviso mais velho que isto, com a data da NT já passada, não é mais novidade. */
const NOTICE_DAYS = 60;

const DATES = /(?:\d{1,2}\/)?\d{1,2}\/\d{4}|\d{1,2} (?:de )?\p{L}{3,} (?:de )?\d{4}/gu;

const isRealDate = (date: string): boolean => {
  const [y, m, d = 1] = date.split('-').map(Number);
  const real = new Date(Date.UTC(y!, m! - 1, d));
  return real.getUTCMonth() === m! - 1 && real.getUTCDate() === d;
};

/** As datas diferentes de uma célula. */
const datesIn = (text: string | null): string[] => [
  ...new Set((text?.match(DATES) ?? []).flatMap((m) => rolloutDate(m) ?? [])),
];

/** A data da célula, só quando há uma e ela existe no calendário. */
function onlyDate(text: string | null): string | null {
  const dates = datesIn(text);
  return dates.length === 1 && isRealDate(dates[0]!) ? dates[0]! : null;
}

/** Se a data ainda não passou; só com o mês, enquanto o mês não acabar. */
const isAhead = (date: string, today: string): boolean => date >= today.slice(0, date.length);

/**
 * A célula parece ter uma data que ainda importa, mas não dá para dizer qual: traz duas,
 * com uma adiante, ou é a da versão atual e está mal escrita ("31/10//2025").
 */
function isUnclear(text: string | null, current: boolean, today: string): boolean {
  if (text === null || onlyDate(text) !== null) return false;
  const dates = datesIn(text);
  return dates.length > 0
    ? dates.some((date) => isAhead(date, today))
    : current && /\d\/\d/.test(text);
}

const documentsLabel = (documents: readonly DocumentType[]): string =>
  documents
    .map((d) => AGENDA_DOCUMENTS.find((x) => x.value === d)?.label ?? DOC_LABEL[d] ?? d)
    .join(', ');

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
    const documents = documentsLabel(item.documents);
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
      const date = onlyDate(row[kind]);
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
  return [...entries.values()].sort(byDate);
}

const byDate = (a: AgendaEntry, b: AgendaEntry): number =>
  a.date.localeCompare(b.date) || a.note.name.localeCompare(b.note.name, 'pt-BR');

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
  upcoming.sort(byDate);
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

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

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
  [...new Set(parts.map((p) => p.version))].join(' e ');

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
