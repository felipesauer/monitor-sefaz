import { ALL_UFS, DocumentType, UF_AUTHORIZERS } from '@monitor-sefaz/catalog';
import { brasiliaDay, type PlannedOutageDTO } from '@monitor-sefaz/contracts';

/**
 * Calendário (iCalendar, RFC 5545) da manutenção programada do SVRS, para assinar no
 * Google Agenda, no Outlook ou no Apple Calendário: um evento semanal, domingo das 7h
 * às 9h no horário de Brasília, e um evento próprio para cada parada anunciada com
 * data. O domingo que o portal do SVRS desmente sai da série por EXDATE; a série e o
 * UID dela não mudam, porque há quem a assine.
 *
 * A coleta grava o arquivo em `data/` a cada rodada. O conteúdo não depende da hora: o
 * DTSTAMP da parada é o dia do aviso, e o da série, a última vez em que um domingo saiu
 * ou voltou. O arquivo publicado só muda quando o catálogo, os avisos ou o quadro mudam.
 */

/** O que muda no calendário além da série semanal. */
export interface CalendarChanges {
  readonly outages: readonly PlannedOutageDTO[];
  /** Os domingos (`AAAA-MM-DD`) fora da série e quando a lista mudou pela última vez. */
  readonly cleared: { readonly sundays: readonly string[]; readonly changedAt: string | null };
}

const NO_CHANGES: CalendarChanges = { outages: [], cleared: { sundays: [], changedAt: null } };

/** Nome do arquivo dentro de `data/` do site. */
export const SVRS_CALENDAR_FILE = 'manutencao-svrs.ics';

/** Primeiro domingo de 2026: a série começa aqui e se repete toda semana. */
const FIRST_SUNDAY = '20260104';
/** Data de publicação da série; mudar o texto dela pede um valor novo. */
const DTSTAMP = '20261223T000000Z';

const DOC_LABEL: Record<DocumentType, string> = {
  [DocumentType.NFe]: 'NF-e',
  [DocumentType.NFCe]: 'NFC-e',
  [DocumentType.CTe]: 'CT-e',
  [DocumentType.MDFe]: 'MDF-e',
  [DocumentType.DCe]: 'DC-e',
  [DocumentType.BPe]: 'BP-e',
  [DocumentType.NFCom]: 'NFCom',
  [DocumentType.NF3e]: 'NF3e',
};

/** "NF-e: AC, AL, …" por documento, ou "todas as UFs", segundo o catálogo. */
export function svrsCoverage(): string[] {
  const lines: string[] = [];
  for (const doc of Object.values(DocumentType)) {
    const map = UF_AUTHORIZERS[doc];
    const ufs = ALL_UFS.filter((uf) => map[uf] === 'SVRS').sort();
    if (ufs.length === 0) continue;
    const who = ufs.length === ALL_UFS.length ? 'todas as UFs' : ufs.join(', ');
    lines.push(`${DOC_LABEL[doc]}: ${who}`);
  }
  return lines;
}

/** Escapa texto de propriedade (RFC 5545, 3.3.11). */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Dobra uma linha em pedaços de até 75 octetos (RFC 5545, 3.1), sem partir caractere. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    // A primeira linha tem 75 octetos; as seguintes, 74 mais o espaço do início.
    const limit = parts.length === 0 ? 75 : 74;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** `2026-12-27` → `20261227`. */
const compactDay = (day: string): string => day.replace(/-/g, '');

/** Um instante na hora de Brasília, como o iCalendar o escreve (`20261227T070000`). */
const localTime = (iso: string): string =>
  new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 19).replace(/[-:]/g, '');

/** O evento de uma parada anunciada. Sem hora no aviso, vale o dia inteiro. */
function outageEvent(outage: PlannedOutageDTO, siteUrl: string): string[] {
  const docs = outage.documents.map((doc) => DOC_LABEL[doc]).join(', ');
  const nextDay = brasiliaDay(Date.parse(`${outage.date}T12:00:00Z`) + 86_400_000);
  const when = outage.start
    ? [
        `DTSTART;TZID=America/Sao_Paulo:${localTime(outage.start)}`,
        ...(outage.end ? [`DTEND;TZID=America/Sao_Paulo:${localTime(outage.end)}`] : []),
      ]
    : [`DTSTART;VALUE=DATE:${compactDay(outage.date)}`, `DTEND;VALUE=DATE:${compactDay(nextDay)}`];
  const missing = outage.start
    ? outage.end
      ? []
      : ['O monitor não achou no aviso a hora do fim.', '']
    : ['O monitor não achou um horário claro no aviso. Confira no portal.', ''];
  const description = [
    `Aviso no portal do SVRS: ${outage.title}`,
    '',
    outage.text,
    '',
    ...missing,
    `Status ao vivo: ${siteUrl}`,
  ].join('\n');
  return [
    'BEGIN:VEVENT',
    `UID:parada-svrs-${outage.id}@monitor-sefaz`,
    `DTSTAMP:${compactDay(outage.publishedAt)}T000000Z`,
    ...when,
    `SUMMARY:${escapeText(`Parada anunciada pelo SVRS: ${docs}`)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `URL:${/^https:\/\/\S+$/.test(outage.link ?? '') ? outage.link : siteUrl}`,
    'TRANSP:TRANSPARENT',
    'CATEGORIES:SEFAZ',
    'END:VEVENT',
  ];
}

export function svrsMaintenanceIcs(
  siteUrl: string,
  { outages, cleared }: CalendarChanges = NO_CHANGES
): string {
  const changedAt = cleared.changedAt?.slice(0, 19).replace(/[-:]/g, '').concat('Z') ?? DTSTAMP;
  const description = [
    'O SVRS (Sefaz Virtual do RS) faz as paradas programadas aos domingos, das 7h às 9h ' +
      '(horário de Brasília). Nem todo domingo tem parada, e às vezes o SVRS anuncia uma em ' +
      'outro dia ou horário. A parada anunciada com data ganha um evento próprio. O domingo em ' +
      'que o portal do SVRS diz que não há manutenção sai deste calendário a partir da sexta à noite.',
    '',
    'Passam pelo SVRS:',
    ...svrsCoverage(),
    '',
    `Status ao vivo: ${siteUrl}`,
  ].join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Monitor SEFAZ//Manutencao do SVRS//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText('Manutenção do SVRS')}`,
    `X-WR-CALDESC:${escapeText('Janela de manutenção programada do SVRS, publicada pelo Monitor SEFAZ.')}`,
    'X-WR-TIMEZONE:America/Sao_Paulo',
    // O SVRS avisa com até 36 horas de antecedência: uma vez por dia seria tarde.
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    // Brasília sem horário de verão desde 2019: UTC-3 o ano todo.
    'BEGIN:VTIMEZONE',
    'TZID:America/Sao_Paulo',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0300',
    'TZOFFSETTO:-0300',
    'TZNAME:-03',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:manutencao-svrs-domingo@monitor-sefaz',
    `DTSTAMP:${changedAt > DTSTAMP ? changedAt : DTSTAMP}`,
    `DTSTART;TZID=America/Sao_Paulo:${FIRST_SUNDAY}T070000`,
    `DTEND;TZID=America/Sao_Paulo:${FIRST_SUNDAY}T090000`,
    'RRULE:FREQ=WEEKLY;BYDAY=SU',
    ...cleared.sundays.map((day) => `EXDATE;TZID=America/Sao_Paulo:${compactDay(day)}T070000`),
    `SUMMARY:${escapeText('Janela de manutenção do SVRS')}`,
    `DESCRIPTION:${escapeText(description)}`,
    `URL:${siteUrl}`,
    'TRANSP:TRANSPARENT',
    'CATEGORIES:SEFAZ',
    'END:VEVENT',
    ...outages.flatMap((outage) => outageEvent(outage, siteUrl)),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** Endereço do site no GitHub Pages, a partir de `GITHUB_REPOSITORY` (`dono/nome`). */
export function siteUrlFromRepository(repository: string | undefined): string {
  const [owner, repo] = (repository || 'felipesauer/monitor-sefaz').split('/');
  return `https://${owner}.github.io/${repo}/`;
}
