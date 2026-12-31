import {
  agendaNotes,
  brasiliaDay,
  noteEntries,
  type AgendaEntry,
  type AgendaNote,
  type NewsItemDTO,
  type NotificationEventDTO,
} from '@monitor-sefaz/contracts';
import type { NotifyResult, PendingDelivery } from '@monitor-sefaz/notifier';

/**
 * Os lembretes das datas das Notas Técnicas: alguns dias antes da homologação e da produção
 * que a tabela da NT traz, sai um `TECHNICAL_NOTE_REMINDER` com o nome, a data e o link. A
 * leitura das datas é a mesma da agenda do site (`noteEntries`, no contracts).
 */

/** Quantos dias antes de cada data sai um lembrete. */
export const NOTE_REMINDER_DAYS: readonly number[] = [7, 1];

/**
 * Os lembretes já dados, para não repetir a cada coleta: a chave (`reminderKey`) e o dia da
 * data lembrada (`AAAA-MM-DD`), que diz quando a chave pode sair do estado.
 */
export type NoteReminders = Readonly<Record<string, string>>;

/** Um lembrete a enviar, com a chave que o marca como dado. */
export interface NoteReminder {
  readonly key: string;
  /** O dia da data lembrada (`AAAA-MM-DD`). */
  readonly date: string;
  readonly event: NotificationEventDTO;
}

const DAY_MS = 86_400_000;

/**
 * Quantos dias de calendário vão de `today` até `date` (os dois `AAAA-MM-DD`). As datas da
 * tabela são do Brasil e `today` é o dia de Brasília: o lembrete de 7 dias de uma data em
 * 11/01 sai no dia 04/01, a qualquer hora desse dia, e não 7 vezes 24 horas antes.
 */
export const daysUntil = (today: string, date: string): number =>
  Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);

/** Uma chave por nota, ambiente, data e antecedência: "NFe|2026.002|production|2027-01-11|7". */
export const reminderKey = (entry: AgendaEntry, days: number): string =>
  `${entry.note.key}|${entry.kind}|${entry.date}|${days}`;

function reminderEvent(entry: AgendaEntry, days: number, occurredAt: string): NotificationEventDTO {
  const { item, name, version, notice } = entry.note;
  return {
    type: 'TECHNICAL_NOTE_REMINDER',
    occurredAt,
    payload: {
      name,
      title: item.title,
      version,
      kind: entry.kind,
      date: entry.date,
      until: entry.until,
      daysBefore: days,
      link: item.link,
      documents: item.documents,
      notice: notice
        ? { title: notice.title, link: notice.link, publishedAt: notice.publishedAt }
        : null,
    },
  };
}

const plainVersion = (version: string): string => version.replace(/\s/g, '').toLowerCase();

/**
 * A versão atual da NT cujo título não diz a versão: a mais nova entre as linhas da tabela.
 * Sem título com versão, `noteEntries` não marca nenhuma data como `older`, e a data que só
 * uma linha anterior traz (talvez trocada) passaria por atual. Com versão no título, `null`.
 */
function newestRowVersion(note: AgendaNote): string | null {
  if (note.version) return null;
  let newest: string | null = null;
  for (const row of note.item.rollout ?? []) {
    const version = plainVersion(row.version);
    if (version && (newest === null || version.localeCompare(newest, 'en', { numeric: true }) > 0))
      newest = version;
  }
  return newest;
}

/**
 * Os lembretes que cabem hoje (dia de Brasília de `occurredAt`) e ainda não foram dados. Só
 * entra a data que a tabela diz sem dúvida:
 *
 * - a célula com duas datas não dá data (`noteEntries`), e a que só diz o mês fica de fora;
 * - só a versão mais nova da NT conta (`agendaNotes`), e dela só as datas da linha da versão
 *   atual: a data que só uma linha de versão anterior traz pode ter sido trocada (`older`).
 *   Quando o título não diz a versão, a atual é a mais nova da tabela (`newestRowVersion`).
 *
 * Uma data trocada por uma versão nova tem outra chave, e a antiga não volta a aparecer.
 */
export function planNoteReminders(
  items: readonly NewsItemDTO[],
  occurredAt: string,
  sent: NoteReminders,
  leadDays: readonly number[] = NOTE_REMINDER_DAYS
): NoteReminder[] {
  const today = brasiliaDay(Date.parse(occurredAt));
  const reminders: NoteReminder[] = [];
  for (const note of agendaNotes(items)) {
    const current = newestRowVersion(note);
    for (const entry of noteEntries(note)) {
      if (entry.date.length !== 10 || entry.older) continue;
      if (current !== null && !entry.parts.some((p) => plainVersion(p.version) === current)) {
        continue;
      }
      const days = daysUntil(today, entry.date);
      if (!leadDays.includes(days)) continue;
      const key = reminderKey(entry, days);
      if (sent[key] !== undefined) continue;
      reminders.push({ key, date: entry.date, event: reminderEvent(entry, days, occurredAt) });
    }
  }
  return reminders;
}

/**
 * Envia os lembretes, um por vez, para saber se CADA um foi entregue, como os avisos da rodada
 * (`sendRoundAlerts`). O que algum canal recebeu fica marcado, e os canais que falharam vão
 * em `pending`, para a próxima coleta tentar só neles. O que nenhum canal recebeu não é
 * marcado: a próxima coleta do mesmo dia o monta de novo. O que nenhum canal quer
 * (`NOTIFY_EVENTS` sem o tipo) conta como dado. As chaves de datas que já passaram saem.
 */
export async function sendNoteReminders(
  notify: (events: readonly NotificationEventDTO[]) => Promise<NotifyResult>,
  reminders: readonly NoteReminder[],
  sent: NoteReminders,
  today: string
): Promise<{ sent: NoteReminders; pending: PendingDelivery[] }> {
  const next: Record<string, string> = Object.fromEntries(
    Object.entries(sent).filter(([, date]) => date >= today)
  );
  const pending: PendingDelivery[] = [];
  for (const { key, date, event } of reminders) {
    const { sent: delivered, failed, undelivered = [] } = await notify([event]);
    if (delivered > 0) pending.push(...undelivered);
    if (delivered > 0 || failed === 0) next[key] = date;
  }
  return { sent: next, pending };
}
