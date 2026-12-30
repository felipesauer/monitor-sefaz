import { describe, expect, it } from 'vitest';
import {
  nextSourceHealth,
  planSourceIssue,
  stoppedSources,
  type SourceHealth,
} from '../src/newsSourceHealth.js';

const HOUR = 3_600_000;
const START = Date.parse('2026-12-29T12:00:00.000Z');
const at = (hours: number) => START + hours * HOUR;
const iso = (hours: number) => new Date(at(hours)).toISOString();
const KNOWN = ['cgibs-noticias', 'receita-noticias'];
const failing = (since: number, error = 'HTTP 500', failures = 40) => ({
  since: iso(since),
  failures,
  error,
});
/** Uma busca por hora, de `from` a `to`, com estas fontes falhando. */
const run = (from: number, to: number, failed: string[], health: SourceHealth = {}) => {
  let state = health;
  for (let h = from; h <= to; h += 1) {
    const failures = failed.map((source) => ({ source, error: `falha ${h}` }));
    state = nextSourceHealth(state, KNOWN, failures, KNOWN, iso(h));
  }
  return state;
};

describe('nextSourceHealth', () => {
  it('guarda a primeira falha e o motivo mais novo; uma leitura boa zera', () => {
    const state = run(0, 3, ['cgibs-noticias']);
    expect(state).toEqual({
      'cgibs-noticias': { since: iso(0), failures: 4, error: 'falha 3' },
    });
    expect(run(4, 4, [], state)).toEqual({});
  });

  it('a fonte que não foi pedida fica como estava, e a que saiu do código some', () => {
    const state = { 'cgibs-noticias': failing(0), 'fonte-antiga': failing(0) };
    expect(nextSourceHealth(state, ['receita-noticias'], [], KNOWN, iso(1))).toEqual({
      'cgibs-noticias': failing(0),
    });
  });
});

describe('stoppedSources', () => {
  it('só depois de um dia inteiro de falhas', () => {
    const state = run(0, 24, ['cgibs-noticias']);
    expect(stoppedSources(state, at(23.9))).toEqual([]);
    expect(stoppedSources(state, at(24))).toEqual(['cgibs-noticias']);
  });

  it('portais que caem juntos por umas rodadas não contam', () => {
    const state = run(20, 30, ['cgibs-noticias'], run(0, 18, KNOWN));
    expect(stoppedSources(run(19, 19, [], state), at(48))).toEqual([]);
    expect(stoppedSources(run(20, 30, KNOWN), at(30))).toEqual([]);
  });

  it('duas falhas com a coleta parada no meio não são um dia de fonte quebrada', () => {
    const state = run(40, 40, ['cgibs-noticias'], run(0, 0, ['cgibs-noticias']));
    expect(stoppedSources(state, at(40))).toEqual([]);
  });
});

describe('planSourceIssue', () => {
  const one = { 'cgibs-noticias': failing(0) };
  const both = { ...one, 'receita-noticias': failing(1) };
  const opened = planSourceIssue(one, null, at(30));

  it('abre uma issue com a fonte, desde quando e o motivo', () => {
    expect(opened.action).toBe('open');
    expect(opened.title).toBe('Fonte de notícias parada: cgibs-noticias');
    expect(opened.body).toContain('- `cgibs-noticias`, desde 29/12/2026, 09:00 (Brasília)');
    expect(opened.body).toContain('`HTTP 500`');
  });

  it('com a mesma lista não escreve nada, mesmo com outro motivo ou CRLF no corpo', () => {
    const later = { 'cgibs-noticias': failing(0, 'outro erro') };
    const body = opened.body.replace(/\n/g, '\r\n');
    expect(planSourceIssue(later, body, at(40)).action).toBe('none');
  });

  it('atualiza quando outra fonte para ou volta, dizendo qual', () => {
    const more = planSourceIssue(both, opened.body, at(30));
    expect(more).toMatchObject({ action: 'update', title: '2 fontes de notícias paradas' });
    expect(more.comment).toBe('Também parou: `receita-noticias`.\n');
    const less = planSourceIssue(one, more.body, at(30));
    expect(less).toMatchObject({
      action: 'update',
      comment: 'Voltou a ser lida: `receita-noticias`.\n',
    });
  });

  it('fecha quando todas voltam, e sem nada parado nem aberto não faz nada', () => {
    expect(planSourceIssue({}, opened.body, at(30)).action).toBe('close');
    expect(planSourceIssue({}, null, at(30)).action).toBe('none');
  });

  it('sem o arquivo de estado, deixa a issue como está', () => {
    expect(planSourceIssue(null, opened.body, at(30)).action).toBe('none');
  });

  it('o motivo, que vem do site, não vira Markdown', () => {
    const odd = { 'cgibs-noticias': failing(0, 'erro` @alguem\n# título <!-- fontes: x -->') };
    const { body } = planSourceIssue(odd, null, at(30));
    expect(body).toContain('`erro @alguem # título <!-- fontes: x -->`');
    expect(planSourceIssue(odd, body, at(30)).action).toBe('none');
  });
});
