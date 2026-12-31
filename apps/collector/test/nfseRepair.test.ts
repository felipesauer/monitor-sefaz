import { describe, expect, it } from 'vitest';
import type { NfseSample, NfseWindowFile } from '@monitor-sefaz/core';
import { NFSE_APIS, nfseEvents, nfseIncidents, recordNfse } from '@monitor-sefaz/core';
import {
  emptyNfseDaily,
  parseNfseDaily,
  recordNfseDaily,
  type NfseDailyFile,
} from '../src/nfseDaily.js';
import { repairNfse } from '../src/nfseRepair.js';

const IDS = NFSE_APIS.map((a) => a.id);
const START = Date.parse('2026-12-22T12:00:00.000Z');
const at = (round: number) => new Date(START + round * 5 * 60_000).toISOString();

const online = (id: string): NfseSample => ({
  id,
  status: 'online',
  httpStatus: 200,
  handshakeMs: 100,
  responseMs: 200,
});
const offline = (id: string, detail: string): NfseSample => ({
  id,
  status: 'offline',
  httpStatus: null,
  handshakeMs: null,
  responseMs: null,
  detail,
});
const ok = () => IDS.map(online);
const noRoute = () => IDS.map((id) => offline(id, 'sem resposta em 15 s'));

/** Passa as rodadas pelas mesmas funções da coleta, como o que ficou gravado. */
function collected(
  rounds: NfseSample[][],
  time: (round: number) => string = at
): { window: NfseWindowFile; daily: NfseDailyFile } {
  let window: NfseWindowFile = { v: 2, rounds: [] };
  let daily = emptyNfseDaily();
  rounds.forEach((samples, i) => {
    const next = recordNfse(window, time(i), samples);
    daily = recordNfseDaily(daily, samples, nfseEvents(window, next, time(i)), time(i));
    window = next;
  });
  return { window, daily };
}

describe('repairNfse', () => {
  it('tira da janela e do dia as rodadas sem rota e as quedas que elas formavam', () => {
    const { window, daily } = collected([ok(), noRoute(), noRoute(), ok(), noRoute(), ok()]);
    expect(daily.days['2026-12-22']).toEqual({ sefin: [3, 6, 1], adn: [3, 6, 1] });

    const fixed = repairNfse(window, daily);
    expect(fixed).toMatchObject({ rounds: 3, incidents: 2 });
    expect(nfseIncidents(fixed.window)).toEqual([]);
    expect(fixed.window.rounds).toHaveLength(6);
    expect(fixed.window.rounds[1]).toEqual({ at: at(1), s: {}, ms: {} });
    expect(fixed.daily.days['2026-12-22']).toEqual({ sefin: [3, 3, 0], adn: [3, 3, 0] });
    // Os arquivos de antes não mudam, e o corrigido passa pela leitura da coleta seguinte.
    expect(daily.days['2026-12-22']!.sefin).toEqual([3, 6, 1]);
    expect(parseNfseDaily(fixed.daily)).toEqual(fixed.daily);
  });

  it('na segunda vez não acha nada', () => {
    const { window, daily } = collected([ok(), noRoute(), noRoute(), ok()]);
    const once = repairNfse(window, daily);
    const twice = repairNfse(once.window, once.daily);
    expect(twice.rounds).toBe(0);
    expect(twice.window).toBe(once.window);
    expect(twice.daily).toBe(once.daily);
  });

  it('preserva a queda de verdade: uma API só, ou o servidor respondendo erro', () => {
    const one = () => [offline('sefin', 'sem resposta em 15 s'), ...IDS.slice(1).map(online)];
    const http = () => IDS.map((id) => offline(id, 'o servidor respondeu HTTP 503'));
    for (const round of [one, http]) {
      const { window, daily } = collected([ok(), round(), round(), ok()]);
      const fixed = repairNfse(window, daily);
      expect(fixed.rounds).toBe(0);
      expect(fixed.daily.days['2026-12-22']!.sefin).toEqual([2, 4, 1]);
    }
  });

  it('a queda de verdade com uma rodada sem rota no meio continua contada', () => {
    const http = () => IDS.map((id) => offline(id, 'o servidor respondeu HTTP 503'));
    const { window, daily } = collected([ok(), http(), http(), noRoute(), http(), ok()]);
    const fixed = repairNfse(window, daily);
    expect(fixed).toMatchObject({ rounds: 1, incidents: 0 });
    expect(fixed.daily.days['2026-12-22']!.sefin).toEqual([2, 5, 1]);
  });

  it('não mexe nas rodadas de depois do corte, que a sonda no Brasil já conferiu', () => {
    const later = (i: number) => new Date(Date.parse(at(i)) + 2 * 86_400_000).toISOString();
    const { window, daily } = collected([ok(), noRoute(), noRoute(), ok()], later);
    expect(repairNfse(window, daily)).toMatchObject({ rounds: 0, incidents: 0 });
  });
});
