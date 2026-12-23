import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentType } from '@monitor-sefaz/catalog';
import { maintenanceFileSchema } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  NOTICE_PAGES,
  applyReadings,
  calendarChanges,
  emptyMaintenanceState,
  loadMaintenanceState,
  maintenanceFile,
  readNoticePage,
  type MaintenanceState,
} from '../src/maintenance.js';
import { svrsMaintenanceIcs } from '../src/svrsCalendar.js';
import { noticeFixture, noticePage, pageOf, withWindow } from './svrsNotices.js';

const at = (iso: string) => Date.parse(iso);
const NFE = pageOf(DocumentType.NFe);
const NFCE = pageOf(DocumentType.NFCe);

/** Lê a página da NF-e em `iso` e devolve o estado novo. */
function read(state: MaintenanceState, html: string, iso: string): MaintenanceState {
  const now = at(iso);
  return applyReadings(state, { NFe: readNoticePage(html, NFE, now) }, now);
}

const CLEAR = noticeFixture('nfe');
const OTHER = withWindow(CLEAR, 'Haverá manutenção no próximo Domingo');

describe('NOTICE_PAGES', () => {
  it('tem a página de cada documento do catálogo', () => {
    expect(NOTICE_PAGES).toHaveLength(Object.values(DocumentType).length);
    expect(NFE.url).toBe('https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos');
  });
});

describe('readNoticePage', () => {
  it('guarda só os avisos recentes', () => {
    const april = readNoticePage(noticeFixture('nfce'), NFCE, at('2025-04-25T12:00:00Z'));
    expect(april.outages.map((o) => o.date)).toEqual(['2025-09-20', '2025-04-27']);
    const today = readNoticePage(noticeFixture('nfce'), NFCE, at('2026-12-23T12:00:00Z'));
    expect(today).toMatchObject({ outages: [], notices: [] });
    expect(today.window).toBe('Não há manutenção prevista para o próximo Domingo');
  });

  it('trata a página sem nenhum aviso como falha', () => {
    expect(() => readNoticePage('<html>Erro</html>', NFE, 0)).toThrow('nenhum aviso');
  });
});

describe('o quadro da janela de domingo', () => {
  it('a frase conhecida desmente o próximo domingo', () => {
    const { window } = read(emptyMaintenanceState(), CLEAR, '2026-12-23T12:00:00Z');
    expect(window).toMatchObject({
      status: 'clear',
      sunday: '2026-12-27',
      readAt: '2026-12-23T12:00:00.000Z',
    });
  });

  it('qualquer outro texto fica como veio, cortado', () => {
    const { window } = read(emptyMaintenanceState(), OTHER, '2026-12-23T12:00:00Z');
    expect(window).toMatchObject({
      status: 'notice',
      text: 'Haverá manutenção no próximo Domingo',
    });
    const long = withWindow(CLEAR, 'x'.repeat(900));
    const cut = read(emptyMaintenanceState(), long, '2026-12-23T12:00:00Z').window;
    expect(cut?.text).toHaveLength(300);
    // Parecida não é igual: não desmente.
    const near = withWindow(CLEAR, 'Não há manutenção prevista para o próximo Domingo, só sábado');
    expect(read(emptyMaintenanceState(), near, '2026-12-23T12:00:00Z').window?.status).toBe(
      'notice'
    );
  });

  it('uma página que diz outra coisa vale mais que as que negam', () => {
    const now = at('2026-12-23T12:00:00Z');
    const state = applyReadings(
      emptyMaintenanceState(),
      { NFe: readNoticePage(OTHER, NFE, now), NFCe: readNoticePage(CLEAR, NFCE, now) },
      now
    );
    expect(state.window?.status).toBe('notice');
  });

  it('no domingo cedo, só desmente a janela de hoje se já dizia o mesmo na véspera', () => {
    const sunday = '2026-12-27T08:30:00Z'; // 5h30 em Brasília
    expect(read(emptyMaintenanceState(), CLEAR, sunday).window?.sunday).toBe('2027-01-03');
    let state = read(emptyMaintenanceState(), CLEAR, '2026-12-27T02:30:00Z');
    state = read(state, CLEAR, '2026-12-27T03:30:00Z');
    state = read(state, CLEAR, '2026-12-27T06:00:00Z');
    expect(read(state, CLEAR, sunday).window?.sunday).toBe('2026-12-27');
    // Outro texto no domingo cedo vale para hoje.
    expect(read(state, OTHER, sunday).window).toMatchObject({
      status: 'notice',
      sunday: '2026-12-27',
    });
  });
});

describe('maintenanceFile', () => {
  const html = noticePage(
    'Manutenção Data Center SVRS',
    'Será executada, em 03/01/2027, a partir das 07h da manhã, com duração de até 2 horas, parada programada dos ambientes de NF-e e NFC-e.',
    '23/12/2026'
  );

  it('traz as próximas paradas e o quadro, no formato do contrato', () => {
    const now = at('2026-12-23T12:00:00Z');
    const file = maintenanceFile(read(emptyMaintenanceState(), html, '2026-12-23T12:00:00Z'), now);
    expect(maintenanceFileSchema.parse(file)).toEqual(file);
    expect(file.updatedAt).toBe('2026-12-23T12:00:00.000Z');
    expect(file.outages).toMatchObject([
      { id: '3100-20270103', start: '2027-01-03T10:00:00.000Z', end: '2027-01-03T12:00:00.000Z' },
    ]);
    // Depois dela, sai.
    const later = maintenanceFile(
      read(emptyMaintenanceState(), html, '2026-12-23T12:00:00Z'),
      at('2027-01-03T12:00:00Z')
    );
    expect(later.outages).toEqual([]);
  });

  it('junta o mesmo aviso publicado em duas páginas, com a chave do menor número', () => {
    const now = at('2026-12-23T12:00:00Z');
    const nfce = html.replace('#3100', '#3099').replace('NF-e e NFC-e', 'NFC-e');
    const file = maintenanceFile(
      applyReadings(
        emptyMaintenanceState(),
        { NFe: readNoticePage(html, NFE, now), NFCe: readNoticePage(nfce, NFCE, now) },
        now
      ),
      now
    );
    expect(file.outages).toMatchObject([{ id: '3099-20270103', documents: ['NFe', 'NFCe'] }]);
  });

  it('o aviso sem data aparece por uma semana, sem virar parada', () => {
    const undated = noticePage('Parada programada', 'Haverá parada no domingo.', '23/12/2026');
    const state = read(emptyMaintenanceState(), undated, '2026-12-23T12:00:00Z');
    const now = maintenanceFile(state, at('2026-12-23T12:00:00Z'));
    expect(now.outages).toEqual([]);
    expect(now.notices.map((n) => n.title)).toEqual(['Parada programada']);
    expect(maintenanceFile(state, at('2027-01-02T12:00:00Z')).notices).toEqual([]);
  });

  it('a página que falha mantém a última leitura dela', () => {
    const state = read(emptyMaintenanceState(), html, '2026-12-23T12:00:00Z');
    const now = at('2026-12-23T13:00:00Z');
    const next = applyReadings(
      state,
      { NFCe: readNoticePage(noticeFixture('nfce'), NFCE, now) },
      now
    );
    expect(maintenanceFile(next, now).outages).toHaveLength(1);
  });
});

describe('domingos desmentidos no calendário', () => {
  it('só entram perto da janela, e saem se o portal mudar o texto', () => {
    // Quinta: o SVRS ainda pode avisar uma manutenção.
    let state = read(emptyMaintenanceState(), CLEAR, '2026-12-24T12:00:00Z');
    expect(state.cleared).toEqual({ sundays: [], changedAt: null });
    // Sexta, 20h: faltam menos de 36 horas.
    state = read(state, CLEAR, '2026-12-25T23:00:00Z');
    const cleared = { sundays: ['2026-12-27'], changedAt: '2026-12-25T23:00:00.000Z' };
    expect(state.cleared).toEqual(cleared);
    // As leituras seguintes, iguais, não mudam nada.
    expect(read(state, CLEAR, '2026-12-26T12:00:00Z').cleared).toEqual(cleared);
    expect(read(state, OTHER, '2026-12-26T13:00:00Z').cleared).toEqual({
      sundays: [],
      changedAt: '2026-12-26T13:00:00.000Z',
    });
    // O domingo que passou continua fora da série.
    expect(read(state, CLEAR, '2026-12-28T12:00:00Z').cleared).toEqual(cleared);
  });

  it('não entra o domingo em que um aviso marca parada', () => {
    const html = noticePage('Parada', 'Parada em 27/12/2026, das 7h às 8h.', '23/12/2026');
    const state = read(emptyMaintenanceState(), html, '2026-12-26T12:00:00Z');
    expect(state.window?.status).toBe('clear');
    expect(state.cleared.sundays).toEqual([]);
  });

  it('o arquivo do calendário é o mesmo de uma leitura para outra', () => {
    const site = 'https://exemplo/';
    const html = noticePage('Parada', 'Parada em 03/01/2027, das 7h às 8h.', '23/12/2026');
    const first = read(emptyMaintenanceState(), html, '2026-12-25T23:00:00Z');
    const second = read(first, html, '2026-12-26T09:00:00Z');
    expect(svrsMaintenanceIcs(site, calendarChanges(second, at('2026-12-26T09:00:00Z')))).toBe(
      svrsMaintenanceIcs(site, calendarChanges(first, at('2026-12-25T23:00:00Z')))
    );
  });
});

describe('loadMaintenanceState', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'paradas-')), 'maintenance-state.json');

  it('relê o que gravou', () => {
    const state = read(emptyMaintenanceState(), CLEAR, '2026-12-25T23:00:00Z');
    writeFileSync(path, JSON.stringify(state));
    expect(loadMaintenanceState(path)).toEqual(state);
  });

  it('descarta só o que está fora do formato', () => {
    const state = read(emptyMaintenanceState(), CLEAR, '2026-12-25T23:00:00Z');
    const warnings: string[] = [];
    writeFileSync(
      path,
      JSON.stringify({
        ...state,
        pages: { ...state.pages, CTe: { readAt: state.window!.readAt, outages: [{}] }, DCe: 1 },
        cleared: { sundays: ['2026-12-27', 'x\r\nBEGIN:VEVENT'], changedAt: null },
      })
    );
    const loaded = loadMaintenanceState(path, (message) => warnings.push(message));
    expect(loaded.pages.NFe).toEqual(state.pages.NFe);
    expect(loaded.pages.CTe).toMatchObject({ outages: [], window: null });
    expect(loaded.pages.DCe).toBeUndefined();
    expect(loaded.cleared.sundays).toEqual(['2026-12-27']);
    expect(warnings).toHaveLength(2);
    writeFileSync(path, '{');
    expect(loadMaintenanceState(path, () => {})).toEqual(emptyMaintenanceState());
  });
});
