import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadHistory } from '../src/historyFile.js';
import { loadIncidentArchive } from '../src/incidentArchive.js';
import { loadMonthlyReports } from '../src/monthlyReports.js';
import { readJsonOrNull } from '../src/stateFile.js';
import { loadTechnicalNotes } from '../src/technicalNotes.js';
import { loadUptimeDaily } from '../src/uptimeDaily.js';

const AT = '2026-12-20T12:00:00.000Z';
const dir = mkdtempSync(join(tmpdir(), 'state-'));

function write(name: string, content: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
}

/** Lê com um log próprio, para conferir o que foi avisado. */
function load<T>(read: (path: string, warn: (m: string) => void) => T, path: string) {
  const log: string[] = [];
  return { value: read(path, (m) => log.push(m)), log };
}

const run = { id: 'NFe:SP', authorizer: 'SP', state: 'DOWN', start: AT, end: AT };

describe('arquivos de estado da coleta', () => {
  it('incidents.json: 500 trechos bons e 1 ruim carregam 500', () => {
    const runs = [...Array.from({ length: 500 }, () => run), { ...run, state: 'MANUTENCAO' }];
    const file = { v: 1, since: AT, updatedAt: AT, runs, readSince: { 'NFe:AC': AT, 'NFe:AL': 3 } };

    const { value, log } = load(loadIncidentArchive, write('incidents.json', file));

    expect(value.runs).toHaveLength(500);
    expect(value).toMatchObject({ since: AT, updatedAt: AT, readSince: { 'NFe:AC': AT } });
    expect(log).toEqual(['incidents.json: 1 trecho(s) fora do formato, descartado(s).']);
  });

  it('incidents.json sem o início da cobertura usa o do trecho mais antigo', () => {
    const { value } = load(
      loadIncidentArchive,
      write('incidents.json', { v: 1, updatedAt: AT, runs: [run] })
    );
    expect(value.since).toBe(AT);
  });

  it('uptime-daily.json: só o contador inválido sai', () => {
    const file = {
      v: 1,
      updatedAt: AT,
      days: { '2026-12-19': { 'NFe:SP': [288, 288], 'NFe:RJ': ['x'] }, '2026-12-20': null },
    };

    const { value, log } = load(loadUptimeDaily, write('uptime-daily.json', file));

    expect(value.days).toEqual({ '2026-12-19': { 'NFe:SP': [288, 288] } });
    expect(log).toEqual(['uptime-daily.json: 2 contador(es) fora do formato, descartado(s).']);
  });

  it('monthly-reports.json: só o mês inválido sai', () => {
    const month = {
      month: '2026-11',
      generatedAt: AT,
      firstDay: '2026-11-01',
      lastDay: '2026-11-30',
      days: 30,
      uptime: [1, 1],
      documents: {},
      ufs: [],
      incidentCount: 0,
      longestIncidents: [],
      incidentsSince: null,
    };

    const { value, log } = load(
      loadMonthlyReports,
      write('monthly-reports.json', { v: 1, months: [month, { month: 'dezembro' }] })
    );

    expect(value.months).toEqual([month]);
    expect(log).toHaveLength(1);
  });

  it('history.json: só o ponto inválido sai, e a fonte desconhecida fica', () => {
    const point = { timestamp: AT, state: 'OPERATIONAL', cStat: 107, latencyMs: 1, source: 'nova' };
    const file = {
      updatedAt: AT,
      series: { 'NFe:SP': [point, { ...point, state: 'X' }], 'NFe:RJ': [{ state: 7 }] },
    };

    const { value, log } = load(loadHistory, write('history.json', file));

    expect(value).toEqual({ updatedAt: AT, series: { 'NFe:SP': [point] } });
    expect(log).toEqual(['history.json: 2 ponto(s) fora do formato, descartado(s).']);
  });

  it('technical-notes.json: só a nota inválida sai', () => {
    const note = { title: 'NT 2026.001', link: null, firstSeenAt: AT };
    const { value } = load(
      loadTechnicalNotes,
      write('technical-notes.json', { updatedAt: AT, notes: [note, { title: 3 }] })
    );
    expect(value.notes).toEqual([note]);
  });

  it('um arquivo que não abre recomeça vazio, com aviso no log', () => {
    const { value, log } = load(loadIncidentArchive, write('incidents.json', '{"v":1,'));
    expect(value.runs).toEqual([]);
    expect(log[0]).toMatch(/^incidents\.json: não deu para ler/);

    const other = load(loadUptimeDaily, write('uptime-daily.json', { v: 2, days: {} }));
    expect(other.value.days).toEqual({});
    expect(other.log).toEqual(['uptime-daily.json: formato desconhecido; recomeçando vazio.']);
  });

  it('ausente, começa vazio sem aviso: é a primeira coleta', () => {
    const { value, log } = load(loadIncidentArchive, join(dir, 'nao-existe.json'));
    expect(value.runs).toEqual([]);
    expect(log).toEqual([]);
  });
});

describe('readJsonOrNull', () => {
  it('devolve o conteúdo do arquivo, ou null quando ele falta ou não abre', () => {
    expect(readJsonOrNull(write('ok.json', { a: 1 }))).toEqual({ a: 1 });
    expect(readJsonOrNull(write('cortado.json', '{"a":'))).toBeNull();
    expect(readJsonOrNull(join(dir, 'nao-existe.json'))).toBeNull();
  });
});
