import { describe, expect, it } from 'vitest';
import { inSvrsMaintenance, nextSvrsMaintenance } from '../src/index.js';
import { SUNDAY_8AM, WEDNESDAY_1PM } from './helpers.js';

describe('nextSvrsMaintenance', () => {
  it('aponta o próximo domingo, das 7h às 9h em Brasília', () => {
    const { start, end } = nextSvrsMaintenance(WEDNESDAY_1PM);
    expect(new Date(start).toISOString()).toBe('2026-12-20T10:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2026-12-20T12:00:00.000Z');
  });

  it('devolve a janela atual quando ela já começou', () => {
    const { start } = nextSvrsMaintenance(SUNDAY_8AM);
    expect(new Date(start).toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });

  it('passa para o domingo seguinte depois das 9h', () => {
    const { start } = nextSvrsMaintenance(Date.parse('2026-12-20T12:00:00.000Z'));
    expect(new Date(start).toISOString()).toBe('2026-12-27T10:00:00.000Z');
  });

  it('trata o sábado à noite em Brasília (já domingo em UTC)', () => {
    const { start } = nextSvrsMaintenance(Date.parse('2026-12-20T01:30:00.000Z'));
    expect(new Date(start).toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });
});

describe('inSvrsMaintenance', () => {
  it('é verdadeiro só dentro da janela', () => {
    expect(inSvrsMaintenance(SUNDAY_8AM)).toBe(true);
    expect(inSvrsMaintenance(Date.parse('2026-12-20T09:59:00.000Z'))).toBe(false);
    expect(inSvrsMaintenance(Date.parse('2026-12-20T12:00:00.000Z'))).toBe(false);
    expect(inSvrsMaintenance(WEDNESDAY_1PM)).toBe(false);
  });
});
