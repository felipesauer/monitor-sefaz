import { ALL_UFS, DocumentType, UF_AUTHORIZERS } from '@monitor-sefaz/catalog';

/**
 * Calendário (iCalendar, RFC 5545) da janela de manutenção programada do SVRS,
 * para assinar no Google Agenda, no Outlook ou no Apple Calendário: um evento
 * semanal, domingo das 7h às 9h no horário de Brasília. É a janela em que o
 * SVRS faz as paradas que anuncia (o site avisa a mesma em
 * `apps/web/src/lib/maintenance.ts`); nem todo domingo tem parada.
 *
 * A coleta grava o arquivo em `data/` a cada rodada. O conteúdo não depende da
 * hora (o DTSTAMP é fixo), então o arquivo publicado só muda quando o catálogo muda.
 */

/** Nome do arquivo dentro de `data/` do site. */
export const SVRS_CALENDAR_FILE = 'manutencao-svrs.ics';

/** Primeiro domingo de 2026: a série começa aqui e se repete toda semana. */
const FIRST_SUNDAY = '20260104';
/** Data fixa de publicação do evento; mudar o conteúdo pede um valor novo. */
const DTSTAMP = '20261216T000000Z';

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

export function svrsMaintenanceIcs(siteUrl: string): string {
  const description = [
    'O SVRS (Sefaz Virtual do RS) faz as paradas programadas aos domingos, das 7h às 9h ' +
      '(horário de Brasília). Nem todo domingo tem parada; quando há, ela fica nesse ' +
      'intervalo e é anunciada no portal do SVRS.',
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
    'REFRESH-INTERVAL;VALUE=DURATION:P1D',
    'X-PUBLISHED-TTL:P1D',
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
    `DTSTAMP:${DTSTAMP}`,
    `DTSTART;TZID=America/Sao_Paulo:${FIRST_SUNDAY}T070000`,
    `DTEND;TZID=America/Sao_Paulo:${FIRST_SUNDAY}T090000`,
    'RRULE:FREQ=WEEKLY;BYDAY=SU',
    `SUMMARY:${escapeText('Janela de manutenção do SVRS')}`,
    `DESCRIPTION:${escapeText(description)}`,
    `URL:${siteUrl}`,
    'TRANSP:TRANSPARENT',
    'CATEGORIES:SEFAZ',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** Endereço do site no GitHub Pages, a partir de `GITHUB_REPOSITORY` (`dono/nome`). */
export function siteUrlFromRepository(repository: string | undefined): string {
  const [owner, repo] = (repository || 'felipesauer/monitor-sefaz').split('/');
  return `https://${owner}.github.io/${repo}/`;
}
