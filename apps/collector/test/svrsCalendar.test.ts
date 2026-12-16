import { describe, expect, it } from 'vitest';
import {
  SVRS_CALENDAR_FILE,
  escapeText,
  foldLine,
  siteUrlFromRepository,
  svrsCoverage,
  svrsMaintenanceIcs,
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
