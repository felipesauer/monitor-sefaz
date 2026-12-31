import { DocumentType } from '@monitor-sefaz/catalog';
import type { PlannedOutageDTO } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyReadings,
  emptyMaintenanceState,
  readNoticePage,
  type MaintenanceState,
} from '../src/maintenance.js';
import { MAX_OUTAGE_EVENTS_PER_READ, maintenanceEvents } from '../src/maintenanceEvents.js';
import { noticeFixture, noticePage, pageOf } from './svrsNotices.js';

const at = (iso: string) => Date.parse(iso);
const NFE = pageOf(DocumentType.NFe);
const NFCE = pageOf(DocumentType.NFCe);

const TITLE = 'Manutenção Data Center SVRS';
const body = (when: string) =>
  `Será executada, em ${when}, com duração de até 2 horas, parada programada dos ambientes de NF-e e NFC-e.`;
const PAGE = noticePage(TITLE, body('03/01/2027, a partir das 07h da manhã'), '23/12/2026');

/** A página com mais um aviso antes dos outros, como o portal põe o mais novo. */
const withNotice = (html: string, extra: string): string =>
  extra.slice(0, extra.indexOf('</article>') + '</article>'.length) + html;

/** O estado depois de ler as páginas dadas em `iso`. */
function read(
  state: MaintenanceState,
  pages: Partial<Record<'NFe' | 'NFCe', string>>,
  iso: string
): MaintenanceState {
  const now = at(iso);
  const readings = Object.fromEntries(
    Object.entries(pages).map(([doc, html]) => [
      doc,
      readNoticePage(html, doc === 'NFe' ? NFE : NFCE, now),
    ])
  );
  return applyReadings(state, readings, now);
}

/** A leitura de `after` sobre `before`, com os avisos que ela gera. */
function events(
  before: MaintenanceState,
  pages: Partial<Record<'NFe' | 'NFCe', string>>,
  iso: string
) {
  const after = read(before, pages, iso);
  return maintenanceEvents(before, after, at(iso));
}

/** As duas páginas já lidas uma vez, sem nenhuma parada. */
const KNOWN = read(
  emptyMaintenanceState(),
  { NFe: noticeFixture('nfe'), NFCe: noticeFixture('nfce') },
  '2026-12-23T11:00:00Z'
);
/** A parada de 03/01 já anunciada. */
const ANNOUNCED = read(KNOWN, { NFe: PAGE }, '2026-12-23T12:00:00Z');

describe('maintenanceEvents', () => {
  it('a primeira leitura só guarda, sem avisar', () => {
    const result = events(emptyMaintenanceState(), { NFe: PAGE }, '2026-12-23T12:00:00Z');
    expect(result).toEqual({ events: [], seeded: true });
  });

  it('uma parada nova gera um aviso só, com documentos, dia, horário e link', () => {
    const result = events(KNOWN, { NFe: PAGE }, '2026-12-23T12:00:00Z');
    expect(result.seeded).toBe(false);
    expect(result.events).toEqual([
      {
        type: 'MAINTENANCE_ANNOUNCED',
        occurredAt: '2026-12-23T12:00:00.000Z',
        payload: {
          outageId: '3100-20270103',
          title: TITLE,
          link: expect.stringContaining('3100') as unknown,
          agency: 'SVRS',
          documents: ['NFe', 'NFCe'],
          date: '2027-01-03',
          start: '2027-01-03T10:00:00.000Z',
          end: '2027-01-03T12:00:00.000Z',
        },
      },
    ]);
    // A leitura seguinte, igual, não repete.
    expect(events(ANNOUNCED, { NFe: PAGE }, '2026-12-23T13:00:00Z').events).toEqual([]);
  });

  it('a mudança de horário avisa, com o horário antigo', () => {
    const later = noticePage(TITLE, body('03/01/2027, a partir das 09h'), '23/12/2026');
    expect(events(ANNOUNCED, { NFe: later }, '2026-12-23T13:00:00Z').events).toMatchObject([
      {
        type: 'MAINTENANCE_CHANGED',
        payload: {
          change: 'rescheduled',
          date: '2027-01-03',
          start: '2027-01-03T12:00:00.000Z',
          previous: { date: '2027-01-03', start: '2027-01-03T10:00:00.000Z' },
        },
      },
    ]);
  });

  it('a mudança de dia no mesmo aviso também é mudança, e não parada nova', () => {
    const moved = noticePage(TITLE, body('10/01/2027, a partir das 07h da manhã'), '23/12/2026');
    const result = events(ANNOUNCED, { NFe: moved }, '2026-12-23T13:00:00Z');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      type: 'MAINTENANCE_CHANGED',
      payload: { change: 'rescheduled', date: '2027-01-10', previous: { date: '2027-01-03' } },
    });
  });

  it('no aviso com duas paradas no mesmo dia, só a que mudou vira mudança', () => {
    const now = at('2026-12-23T12:00:00Z');
    const outage = (hour: number): PlannedOutageDTO => ({
      id: '3200-20270103',
      title: TITLE,
      link: null,
      agency: 'SVRS',
      documents: [DocumentType.NFe],
      publishedAt: '2026-12-23',
      text: '',
      date: '2027-01-03',
      start: `2027-01-03T${String(hour + 3).padStart(2, '0')}:00:00.000Z`,
      end: `2027-01-03T${String(hour + 4).padStart(2, '0')}:00:00.000Z`,
    });
    const state = (outages: PlannedOutageDTO[]): MaintenanceState => ({
      ...emptyMaintenanceState(),
      pages: { NFe: { readAt: new Date(now).toISOString(), window: null, outages, notices: [] } },
    });
    // A das 14h passou para as 8h; a das 10h segue igual.
    const result = maintenanceEvents(
      state([outage(10), outage(14)]),
      state([outage(8), outage(10)]),
      now
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      type: 'MAINTENANCE_CHANGED',
      payload: {
        change: 'rescheduled',
        start: '2027-01-03T11:00:00.000Z',
        previous: { start: '2027-01-03T17:00:00.000Z' },
      },
    });
  });

  it('o cancelamento avisa, com o horário que a parada tinha', () => {
    const off = withNotice(
      PAGE,
      noticePage(
        'Cancelamento de parada',
        'A parada programada para 03/01/2027 foi cancelada.',
        '28/12/2026',
        3101
      )
    );
    expect(events(ANNOUNCED, { NFe: off }, '2026-12-28T13:00:00Z').events).toMatchObject([
      {
        type: 'MAINTENANCE_CHANGED',
        payload: {
          change: 'cancelled',
          title: TITLE,
          date: '2027-01-03',
          start: '2027-01-03T10:00:00.000Z',
        },
      },
    ]);
  });

  it('parada que já passou não vira cancelamento', () => {
    const gone = noticeFixture('nfe');
    expect(events(ANNOUNCED, { NFe: gone }, '2027-01-03T12:00:00Z').events).toEqual([]);
  });

  it('a página falhou: vale a leitura anterior, e nada muda', () => {
    expect(events(ANNOUNCED, {}, '2026-12-23T13:00:00Z').events).toEqual([]);
  });

  it('a página de um documento lida pela primeira vez só guarda', () => {
    const onlyNfe = read(
      emptyMaintenanceState(),
      { NFe: noticeFixture('nfe') },
      '2026-12-23T11:00:00Z'
    );
    const nfce = PAGE.replace('NF-e e NFC-e', 'NFC-e');
    expect(events(onlyNfe, { NFCe: nfce }, '2026-12-23T12:00:00Z').events).toEqual([]);
  });

  it('o mesmo aviso lido depois em outra página, com outro número, não avisa de novo', () => {
    const nfce = PAGE.replace('#3100', '#3099').replace('NF-e e NFC-e', 'NFC-e');
    expect(events(ANNOUNCED, { NFCe: nfce }, '2026-12-23T13:00:00Z').events).toEqual([]);
  });

  it(`mais de ${MAX_OUTAGE_EVENTS_PER_READ} de uma vez viram um aviso só, resumido`, () => {
    const outage = (day: number): PlannedOutageDTO => {
      const date = `2027-02-${String(day).padStart(2, '0')}`;
      return {
        id: `${4000 + day}-${date.replace(/-/g, '')}`,
        title: `Parada ${day}`,
        link: null,
        agency: 'SVRS',
        documents: [DocumentType.CTe],
        publishedAt: '2026-12-23',
        text: '',
        date,
        start: null,
        end: null,
      };
    };
    const now = at('2026-12-23T12:00:00Z');
    const page = (outages: PlannedOutageDTO[]) => ({
      readAt: new Date(now).toISOString(),
      window: null,
      outages,
      notices: [],
    });
    const before = { ...emptyMaintenanceState(), pages: { CTe: page([]) } };
    const many = Array.from({ length: MAX_OUTAGE_EVENTS_PER_READ + 1 }, (_, i) => outage(i + 1));
    const after = { ...before, pages: { CTe: page(many) } };
    const { events: burst } = maintenanceEvents(before, after, now);
    expect(burst).toHaveLength(1);
    expect(burst[0]).toMatchObject({
      type: 'MAINTENANCE_ANNOUNCED',
      payload: {
        title: '9 paradas novas de uma vez: Parada 1; Parada 2; Parada 3 e mais 6',
        count: 9,
        documents: ['CTe'],
      },
    });
    // Até o limite, um aviso por parada.
    const few = { ...before, pages: { CTe: page(many.slice(0, MAX_OUTAGE_EVENTS_PER_READ)) } };
    expect(maintenanceEvents(before, few, now).events).toHaveLength(MAX_OUTAGE_EVENTS_PER_READ);
    // E o contrário: todas somem de uma vez.
    expect(maintenanceEvents(after, before, now).events).toMatchObject([
      { type: 'MAINTENANCE_CHANGED', payload: { count: 9 } },
    ]);
  });
});
