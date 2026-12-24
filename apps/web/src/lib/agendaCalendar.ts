import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import {
  AGENDA_KIND_LABEL,
  agendaNotes,
  daysBefore,
  noteEntries,
  olderDateTag,
  olderDateText,
  partsText,
  type AgendaEntry,
} from './agenda.js';
import { AGENDA, pagePath } from './pages.js';
import { dayKey } from './time.js';

/**
 * A agenda em iCalendar, para assinar no Google Agenda, no Outlook ou no iPhone: um
 * evento de dia inteiro por data. O leitor confere o endereço de tempos em tempos, e a
 * data que muda na NT troca de evento (o dia faz parte do UID).
 */

/** Quantos dias a data passada segue no calendário de quem assina. */
const KEEP_DAYS = 90;

/** Escapa um valor de texto do iCalendar (RFC 5545, 3.3.11). */
export function escapeIcsText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- os caracteres de controle são o alvo
      .replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n|\r|\n/g, '\\n')
  );
}

/** Dobra a linha em pedaços de até 75 octetos (RFC 5545, 3.1), sem partir caractere. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  let folded = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      folded += '\r\n ';
      size = 1;
    }
    folded += char;
    size += bytes;
  }
  return folded;
}

/** "2027-03-01" → "20270301"; `add` soma dias (o DTEND de dia inteiro é o dia seguinte). */
const icsDate = (day: string, add = 0): string => daysBefore(day, -add).replace(/-/g, '');

const icsStamp = (ms: number): string =>
  `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

function renderEvent(entry: AgendaEntry, page: string): string[] {
  const { note, kind, date, until, parts, older } = entry;
  const { item, notice } = note;
  const summary = [
    `${note.name}: ${AGENDA_KIND_LABEL[kind].toLowerCase()}`,
    until ? ' (até este dia)' : '',
    older ? olderDateTag(entry) : '',
    notice ? ' (confira: há aviso posterior)' : '',
  ].join('');
  const description = [
    partsText(parts),
    older ? olderDateText(entry) : '',
    'Data prevista na própria Nota Técnica; o portal pode adiar por aviso.',
    notice ? `Aviso posterior sobre as datas: ${notice.title} ${notice.link ?? ''}`.trim() : '',
    item.link ? `Nota Técnica: ${item.link}` : '',
    `Agenda completa: ${page}`,
  ].filter(Boolean);
  const uid = `${note.key}-${kind}-${date}`
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w.-]+/g, '-')
    .toLowerCase();
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@monitor-sefaz`,
    // Quando a informação mudou, e não a hora do build: o arquivo só muda com a agenda.
    `DTSTAMP:${icsStamp(Date.parse(item.rolloutReadAt ?? item.firstSeenAt))}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`,
    `DTEND;VALUE=DATE:${icsDate(date, 1)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description.join('\n'))}`,
    'TRANSP:TRANSPARENT',
    'CATEGORIES:SEFAZ',
    'END:VEVENT',
  ];
}

/**
 * O `.ics` das datas a partir de 90 dias atrás. A data só com o mês ("03/2027") fica de
 * fora: pôr num dia seria inventar o dia.
 */
export function renderAgendaCalendar(
  news: readonly NewsItemDTO[],
  now: number,
  siteUrl: string
): string {
  const since = daysBefore(dayKey(now), KEEP_DAYS);
  const page = `${siteUrl}${pagePath(AGENDA)}`;
  const entries = agendaNotes(news)
    .flatMap(noteEntries)
    .filter((e) => e.date.length === 10 && e.date >= since)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Monitor SEFAZ//Agenda das Notas Tecnicas//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText('Agenda das Notas Técnicas')}`,
    `X-WR-CALDESC:${escapeIcsText('Datas de homologação e produção das Notas Técnicas de documentos fiscais, publicadas pelo Monitor SEFAZ.')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
    ...entries.flatMap((e) => renderEvent(e, page)),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
