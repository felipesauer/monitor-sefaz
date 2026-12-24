import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import {
  isWindowClear,
  nextSvrsWindow,
  outageSpan,
  upcomingOutages,
  type MaintenanceFileDTO,
  type PlannedOutageDTO,
} from '../src/index.js';

const outage = (overrides: Partial<PlannedOutageDTO> = {}): PlannedOutageDTO => ({
  id: '1-20261227',
  title: 'Parada',
  link: null,
  agency: 'SVRS',
  documents: [DocumentType.NFe],
  publishedAt: '2026-12-24',
  text: '',
  date: '2026-12-27',
  start: '2026-12-27T10:00:00.000Z',
  end: '2026-12-27T12:00:00.000Z',
  ...overrides,
});

const file = (
  window: Partial<NonNullable<MaintenanceFileDTO['window']>> = {},
  outages: PlannedOutageDTO[] = []
): MaintenanceFileDTO => ({
  updatedAt: '2026-12-26T12:00:00.000Z',
  window: {
    status: 'clear',
    text: 'Não há manutenção prevista para o próximo Domingo',
    sunday: '2026-12-27',
    readAt: '2026-12-26T12:00:00.000Z',
    ...window,
  },
  outages,
  notices: [],
});

const at = (iso: string) => Date.parse(iso);

describe('nextSvrsWindow', () => {
  it('é a de hoje até as 9h do domingo de Brasília, e depois a do outro domingo', () => {
    expect(nextSvrsWindow(at('2026-12-23T12:00:00Z')).sunday).toBe('2026-12-27');
    // Sábado à noite em Brasília, já domingo em UTC.
    expect(nextSvrsWindow(at('2026-12-27T01:30:00Z')).sunday).toBe('2026-12-27');
    expect(nextSvrsWindow(at('2026-12-27T11:59:00Z')).sunday).toBe('2026-12-27');
    expect(nextSvrsWindow(at('2026-12-27T12:00:00Z')).sunday).toBe('2027-01-03');
    expect(nextSvrsWindow(at('2026-12-23T12:00:00Z')).start).toBe(at('2026-12-27T10:00:00Z'));
  });
});

describe('isWindowClear', () => {
  const now = at('2026-12-26T14:00:00Z');

  it('aceita a frase conhecida lida há pouco, só para o domingo de que ela fala', () => {
    expect(isWindowClear(file(), '2026-12-27', now)).toBe(true);
    expect(isWindowClear(file(), '2027-01-03', now)).toBe(false);
  });

  it('não vale com leitura velha, outro texto ou sem arquivo', () => {
    expect(isWindowClear(file(), '2026-12-27', at('2026-12-26T15:01:00Z'))).toBe(false);
    expect(isWindowClear(file({ status: 'notice' }), '2026-12-27', now)).toBe(false);
    expect(isWindowClear(file({ readAt: 'x' }), '2026-12-27', now)).toBe(false);
    expect(isWindowClear(null, '2026-12-27', now)).toBe(false);
  });

  it('não vale quando um aviso marca parada no horário da janela', () => {
    expect(isWindowClear(file({}, [outage()]), '2026-12-27', now)).toBe(false);
    // Sem hora no aviso, a parada pode ser a qualquer hora do dia.
    const allDay = outage({ start: null, end: null });
    expect(isWindowClear(file({}, [allDay]), '2026-12-27', now)).toBe(false);
    const saturday = outage({
      date: '2026-12-26',
      start: '2026-12-26T03:00:00.000Z',
      end: '2026-12-26T08:00:00.000Z',
    });
    expect(isWindowClear(file({}, [saturday]), '2026-12-27', now)).toBe(true);
  });
});

describe('upcomingOutages', () => {
  it('tira a que acabou e ordena pela mais próxima', () => {
    const later = outage({ id: 'b', date: '2027-01-03', start: null, end: null });
    const list = [later, outage()];
    expect(upcomingOutages(list, at('2026-12-27T11:00:00Z')).map((o) => o.id)).toEqual([
      '1-20261227',
      'b',
    ]);
    expect(upcomingOutages(list, at('2026-12-27T12:00:00Z')).map((o) => o.id)).toEqual(['b']);
  });

  it('sem hora do fim, a parada vale até o fim do dia em Brasília', () => {
    expect(outageSpan(outage({ end: null })).end).toBe(at('2026-12-28T03:00:00Z'));
  });
});
