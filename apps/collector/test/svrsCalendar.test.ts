import { DocumentType } from '@monitor-sefaz/catalog';
import type { PlannedOutageDTO } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  SVRS_CALENDAR_FILE,
  escapeText,
  foldLine,
  siteUrlFromRepository,
  svrsCoverage,
  svrsMaintenanceIcs,
  type CalendarChanges,
} from '../src/svrsCalendar.js';

const SITE = 'https://felipesauer.github.io/monitor-sefaz/';

/** Desfaz a dobra das linhas (RFC 5545, 3.1). */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n');
}

describe('svrsMaintenanceIcs', () => {
  const ics = svrsMaintenanceIcs(SITE);
  const lines = unfold(ics);

  it('tem um evento semanal, domingo das 7h às 9h em Brasília', () => {
    expect(lines).toContain('DTSTART;TZID=America/Sao_Paulo:20260104T070000');
    expect(lines).toContain('DTEND;TZID=America/Sao_Paulo:20260104T090000');
    expect(lines).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU');
    expect(lines).toContain('TZOFFSETTO:-0300');
    // 04/01/2026 é domingo.
    expect(new Date(Date.UTC(2026, 0, 4)).getUTCDay()).toBe(0);
  });

  it('é um VCALENDAR válido, com CRLF e linhas de até 75 octetos', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
    for (const raw of ics.split('\r\n')) {
      expect(new TextEncoder().encode(raw).length).toBeLessThanOrEqual(75);
    }
  });

  it('não marca o horário como ocupado e leva o link do site', () => {
    expect(lines).toContain('TRANSP:TRANSPARENT');
    expect(lines).toContain(`URL:${SITE}`);
    const description = lines.find((l) => l.startsWith('DESCRIPTION:')) ?? '';
    expect(description).toContain('Nem todo domingo tem parada');
    expect(description).toContain('MDF-e: todas as UFs');
  });

  it('não depende da hora em que roda', () => {
    expect(svrsMaintenanceIcs(SITE)).toBe(ics);
    expect(SVRS_CALENDAR_FILE).toBe('manutencao-svrs.ics');
  });
});

describe('svrsMaintenanceIcs com o que o portal diz', () => {
  const outage: PlannedOutageDTO = {
    id: '2944-20261226',
    title: 'Manutenção Data Center; SVRS',
    link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/2944',
    agency: 'SVRS',
    documents: [DocumentType.NFe, DocumentType.NFCe],
    publishedAt: '2026-12-23',
    text: 'Será executada, em 26/12/2026',
    date: '2026-12-26',
    start: '2026-12-26T03:00:00.000Z',
    end: '2026-12-26T08:00:00.000Z',
  };
  const none: CalendarChanges['cleared'] = { sundays: [], changedAt: null };
  const events = (outages: PlannedOutageDTO[], cleared = none) => {
    const lines = unfold(svrsMaintenanceIcs(SITE, { outages, cleared }));
    return lines
      .join('\n')
      .split('BEGIN:VEVENT\n')
      .slice(1)
      .map((event) => event.split('\n'));
  };

  it('a parada com data vira um evento próprio, e a série continua', () => {
    const [series, own] = events([outage]);
    expect(series).toContain('UID:manutencao-svrs-domingo@monitor-sefaz');
    expect(series).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU');
    expect(own).toEqual(
      expect.arrayContaining([
        'UID:parada-svrs-2944-20261226@monitor-sefaz',
        'DTSTAMP:20261223T000000Z',
        'DTSTART;TZID=America/Sao_Paulo:20261226T000000',
        'DTEND;TZID=America/Sao_Paulo:20261226T050000',
        'SUMMARY:Parada anunciada pelo SVRS: NF-e\\, NFC-e',
        `URL:${outage.link}`,
      ])
    );
    expect(own!.find((l) => l.startsWith('DESCRIPTION:'))).toContain('Data Center\\; SVRS');
  });

  it('sem hora no aviso, o evento é do dia inteiro; sem fim, não inventa um', () => {
    const [, allDay] = events([{ ...outage, start: null, end: null }]);
    expect(allDay).toContain('DTSTART;VALUE=DATE:20261226');
    expect(allDay).toContain('DTEND;VALUE=DATE:20261227');
    const [, open] = events([{ ...outage, end: null }]);
    expect(open!.some((l) => l.startsWith('DTEND'))).toBe(false);
  });

  it('não põe no arquivo um link que não é https', () => {
    const [, own] = events([{ ...outage, link: 'https://x\r\nBEGIN:VALARM' }]);
    expect(own).toContain(`URL:${SITE}`);
  });

  it('o domingo desmentido sai da série, com a data da mudança', () => {
    const cleared = { sundays: ['2026-12-27'], changedAt: '2026-12-25T23:00:00.000Z' };
    const [series] = events([], cleared);
    expect(series).toContain('EXDATE;TZID=America/Sao_Paulo:20261227T070000');
    expect(series).toContain('DTSTAMP:20261225T230000Z');
    expect(series).toContain('DTSTART;TZID=America/Sao_Paulo:20260104T070000');
  });
});

describe('svrsCoverage', () => {
  it('lista as UFs de cada documento que passam pelo SVRS, segundo o catálogo', () => {
    const coverage = svrsCoverage();
    expect(coverage.find((l) => l.startsWith('NF-e:'))).toContain('AC');
    expect(coverage.find((l) => l.startsWith('NF-e:'))).not.toContain('SP');
  });
});

describe('escapeText e foldLine', () => {
  it('escapam vírgula, ponto e vírgula, barra e quebra de linha', () => {
    expect(escapeText('a, b; c\\d\ne')).toBe('a\\, b\\; c\\\\d\\ne');
  });

  it('dobram sem partir um caractere acentuado', () => {
    const long = `DESCRIPTION:${'manutenção '.repeat(20)}`;
    const folded = foldLine(long);
    expect(folded.replace(/\r\n /g, '')).toBe(long);
    expect(folded).not.toContain('�');
  });
});

describe('siteUrlFromRepository', () => {
  it('monta o endereço do Pages', () => {
    expect(siteUrlFromRepository('dono/repo')).toBe('https://dono.github.io/repo/');
    expect(siteUrlFromRepository(undefined)).toBe(SITE);
  });
});
