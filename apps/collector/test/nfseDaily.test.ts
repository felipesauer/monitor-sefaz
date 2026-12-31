import { describe, expect, it } from 'vitest';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import {
  emptyNfseDaily,
  parseNfseDaily,
  recordNfseDaily,
  seedNfseDaily,
} from '../src/nfseDaily.js';
import type { NfseWindowFile } from '@monitor-sefaz/core';

const down = (api: string, since: string): NotificationEventDTO => ({
  type: 'NFSE_DOWN',
  serviceId: `NFSe:${api}`,
  occurredAt: since,
  payload: { api, name: api, since },
});

describe('recordNfseDaily', () => {
  it('soma só as APIs de produção, com lenta contando como no ar', () => {
    const at = '2026-12-16T15:00:00.000Z';
    const daily = recordNfseDaily(
      emptyNfseDaily(),
      [
        { id: 'sefin', status: 'online' },
        { id: 'adn', status: 'slow' },
        { id: 'sefin-restrita', status: 'offline' },
      ],
      [],
      at
    );
    expect(daily.updatedAt).toBe(at);
    expect(daily.days).toEqual({ '2026-12-16': { sefin: [1, 1, 0], adn: [1, 1, 0] } });
    const next = recordNfseDaily(daily, [{ id: 'sefin', status: 'offline' }], [], at);
    expect(next.days['2026-12-16']!.sefin).toEqual([1, 2, 0]);
    // O arquivo de antes não muda.
    expect(daily.days['2026-12-16']!.sefin).toEqual([1, 1, 0]);
  });

  it('conta a queda no dia em que ela começou, no horário de Brasília', () => {
    // 23h55 de 30/11 em Brasília, aviso já em 01/12.
    const daily = recordNfseDaily(
      emptyNfseDaily(),
      [{ id: 'sefin', status: 'offline' }],
      [
        down('sefin', '2026-12-01T02:55:00.000Z'),
        down('sefin-restrita', '2026-12-01T03:00:00.000Z'),
      ],
      '2026-12-01T03:05:00.000Z'
    );
    expect(daily.days['2026-11-30']).toEqual({ sefin: [0, 0, 1] });
    expect(daily.days['2026-12-01']).toEqual({ sefin: [0, 1, 0] });
  });

  it('tira os dias além da retenção', () => {
    const old = {
      ...emptyNfseDaily(),
      days: { '2026-01-01': { sefin: [1, 1, 0] as [number, number, number] } },
    };
    const daily = recordNfseDaily(
      old,
      [{ id: 'sefin', status: 'online' }],
      [],
      '2026-12-16T15:00:00.000Z'
    );
    expect(Object.keys(daily.days)).toEqual(['2026-12-16']);
  });
});

describe('parseNfseDaily', () => {
  it('começa vazio com arquivo ausente ou de outra versão', () => {
    expect(parseNfseDaily(null)).toEqual(emptyNfseDaily());
    expect(parseNfseDaily({ v: 2, days: {} })).toEqual(emptyNfseDaily());
  });

  it('deixa de fora contadores que não fazem sentido', () => {
    const file = parseNfseDaily({
      v: 1,
      updatedAt: 'x',
      days: {
        '2026-12-15': { sefin: [3, 4, 1], adn: [5, 4, 0], x: [1, 2] },
        ontem: { sefin: [1, 1, 0] },
      },
    });
    expect(file.days).toEqual({ '2026-12-15': { sefin: [3, 4, 1] } });
  });
});

describe('seedNfseDaily', () => {
  const window: NfseWindowFile = {
    v: 2,
    rounds: [
      // 15/12 em Brasília: duas rodadas seguidas fora fazem uma queda da Sefin.
      { at: '2026-12-15T12:00:00.000Z', s: { sefin: 'x', adn: 'o' }, ms: {} },
      { at: '2026-12-15T12:05:00.000Z', s: { sefin: 'x', adn: 's' }, ms: {} },
      {
        at: '2026-12-15T12:10:00.000Z',
        s: { sefin: 'o', adn: 'o', 'sefin-restrita': 'x' },
        ms: {},
      },
      // 16/12, hoje.
      { at: '2026-12-16T12:00:00.000Z', s: { sefin: 'o', adn: 'o' }, ms: {} },
    ],
  };

  it('preenche os dias que faltam, e hoje só com o arquivo vazio', () => {
    const seeded = seedNfseDaily(emptyNfseDaily(), window, '2026-12-16');
    expect(seeded.days).toEqual({
      '2026-12-15': { sefin: [1, 3, 1], adn: [3, 3, 0] },
      '2026-12-16': { sefin: [1, 1, 0], adn: [1, 1, 0] },
    });
    const started = {
      ...emptyNfseDaily(),
      days: { '2026-12-16': { sefin: [9, 9, 0] as [number, number, number] } },
    };
    expect(seedNfseDaily(started, window, '2026-12-16').days).toEqual({
      '2026-12-15': { sefin: [1, 3, 1], adn: [3, 3, 0] },
      '2026-12-16': { sefin: [9, 9, 0] },
    });
  });
});
