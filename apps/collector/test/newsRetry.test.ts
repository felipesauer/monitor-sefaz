import { describe, expect, it } from 'vitest';
import {
  MAX_NEWS_RETRIES,
  NO_RETRY,
  nextRetryState,
  parseRetryState,
  planNewsFetch,
  type NewsRetryState,
} from '../src/newsRetry.js';

const HOUR = 60 * 60_000;
const UPDATED = '2026-12-23T12:00:00.000Z';
const after = (minutes: number) => Date.parse(UPDATED) + minutes * 60_000;
const plan = (minutes: number, state: NewsRetryState) =>
  planNewsFetch(UPDATED, after(minutes), HOUR, state);

describe('planNewsFetch', () => {
  it('na hora da atualização busca todas; antes dela, só as que falharam', () => {
    const state = { failed: ['receita-noticias'], retries: 0 };
    expect(plan(5, state)).toEqual({ only: ['receita-noticias'] });
    expect(plan(60, state)).toBe('all');
    expect(plan(5, NO_RETRY)).toBe('none');
  });

  it('com a fonte fora do ar, para depois do limite e volta na atualização seguinte', () => {
    let state = nextRetryState('all', NO_RETRY, ['a', 'b']);
    let tries = 0;
    for (let minute = 5; minute < 60; minute += 5) {
      const next = plan(minute, state);
      if (next === 'none') continue;
      tries += 1;
      state = nextRetryState(next, state, ['a', 'b']);
    }
    expect(tries).toBe(MAX_NEWS_RETRIES);
    expect(plan(60, state)).toBe('all');
    expect(nextRetryState('all', state, ['a'])).toEqual({ failed: ['a'], retries: 0 });
  });
});

describe('nextRetryState', () => {
  it('guarda só as que seguem falhando, e limpa quando todas respondem', () => {
    const state = { failed: ['a', 'b'], retries: 0 };
    const only = { only: state.failed };
    expect(nextRetryState(only, state, ['b'])).toEqual({ failed: ['b'], retries: 1 });
    expect(nextRetryState(only, state, [])).toEqual(NO_RETRY);
    expect(nextRetryState('none', state, [])).toBe(state);
  });
});

describe('parseRetryState', () => {
  it('lê o que foi gravado e ignora o que está fora do formato', () => {
    const state = { failed: ['a'], retries: 2 };
    expect(parseRetryState(JSON.stringify(state))).toEqual(state);
    for (const raw of ['', 'null', '{}', '{"failed":[1],"retries":0}', '{"failed":["a"]}']) {
      expect(parseRetryState(raw)).toEqual(NO_RETRY);
    }
  });
});
