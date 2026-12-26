import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import type { FastifyInstance } from 'fastify';
import {
  compactHistoryResponseSchema,
  expandCompactHistory,
  historyFileSchema,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const STEP = 5 * 60_000;
const START = Date.parse('2026-12-23T10:00:00.000Z');

function service(state: ServiceStatusDTO['state'], at: number): ServiceStatusDTO {
  return {
    id: 'NFe:MT',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'MT',
    authorizer: 'MT',
    environment: 'production',
    state,
    cStat: state === 'OPERATIONAL' ? 107 : 109,
    xMotivo: null,
    latencyMs: 100,
    error: null,
    checkedAt: new Date(at).toISOString(),
  };
}

describe('histórico do Redis', () => {
  let app: FastifyInstance;
  let store: RedisStatusStore;
  let at: number;

  const round = async (state: ServiceStatusDTO['state']) => {
    at += STEP;
    await store.saveSnapshot('production', [service(state, at)]);
  };

  beforeEach(async () => {
    const redis = new RedisMock() as unknown as Redis;
    await redis.flushall();
    at = START;
    store = new RedisStatusStore(redis, () => at);
    app = await buildApp({ store });
    await round('OPERATIONAL');
    await round('DOWN');
    await round('DOWN');
  });

  afterEach(() => app.close());

  it('GET /api/v1/history devolve a série no formato compacto, até a última rodada', async () => {
    const history = compactHistoryResponseSchema.parse(
      (await app.inject('/api/v1/history')).json()
    );
    expect(history.updatedAt).toBe(new Date(START + 3 * STEP).toISOString());
    expect(history.segments['NFe:MT']).toEqual([
      [START + STEP, 'OPERATIONAL', 107],
      [START + 2 * STEP, 'DOWN', 109],
    ]);
    expect(expandCompactHistory(history, 'NFe:MT').map((p) => p.state)).toEqual([
      'OPERATIONAL',
      'DOWN',
      'DOWN',
    ]);
  });

  it('serve os mesmos dados nos endereços que o site lê em /data/', async () => {
    const body = async (url: string) => (await app.inject(url)).json();
    expect(await body('/data/status.json')).toEqual(await body('/api/v1/status'));
    expect(await body('/data/summary.json')).toEqual(await body('/api/v1/summary'));
    expect(await body('/data/history-compact.json')).toEqual(await body('/api/v1/history'));
    const file = historyFileSchema.parse(await body('/data/history.json'));
    expect(file.updatedAt).toBe(new Date(START + 3 * STEP).toISOString());
    expect(file.series['NFe:MT']![0]).toMatchObject({ state: 'OPERATIONAL', latencyMs: 100 });
  });

  it('o /incidents filtra por estado e documento, e recusa o que não existe', async () => {
    const both = (state: ServiceStatusDTO['state']) => {
      const mt = service(state, at);
      const sp = { ...mt, id: 'CTe:SP', document: 'CTe' as typeof mt.document, uf: 'SP' };
      return store.saveSnapshot('production', [mt, sp]);
    };
    at += STEP;
    await both('DOWN');
    const ids = async (query: string) => {
      const res = await app.inject(`/api/v1/incidents?${query}`);
      expect(res.statusCode, query).toBe(200);
      return (res.json().incidents as { serviceId: string }[]).map((i) => i.serviceId).sort();
    };
    expect(await ids('')).toEqual(['CTe:SP', 'NFe:MT']);
    expect(await ids('uf=mt')).toEqual(['NFe:MT']);
    expect(await ids('uf=SP,MT&document=ct-e')).toEqual(['CTe:SP']);
    expect(await ids('uf=AC&period=72h')).toEqual([]);

    const refused = await app.inject('/api/v1/incidents?uf=SP,XX');
    expect(refused.statusCode).toBe(400);
    expect(refused.json().issues).toMatchObject([
      { path: 'uf', message: expect.stringContaining('XX') },
    ]);
  });

  it('lê o Redis uma vez por rodada, para o histórico e os incidentes', async () => {
    const read = vi.spyOn(store, 'getStoredHistory');
    const get = () =>
      Promise.all(
        ['history', 'incidents?period=6h', 'incidents?period=72h'].map((path) =>
          app.inject(`/api/v1/${path}`)
        )
      );
    await get();
    const [, before] = await get();
    expect(read).toHaveBeenCalledOnce();
    expect(before!.json().incidents).toMatchObject([
      { serviceId: 'NFe:MT', endedAt: null, worstState: 'DOWN' },
    ]);

    await round('OPERATIONAL');
    const [, after] = await get();
    expect(read).toHaveBeenCalledTimes(2);
    expect(after!.json().incidents[0].endedAt).toBe(new Date(at).toISOString());
  });

  it('uma falha do Redis não fica guardada até a rodada seguinte', async () => {
    vi.spyOn(store, 'getStoredHistory').mockRejectedValueOnce(new Error('fora'));
    expect((await app.inject('/api/v1/history')).statusCode).toBe(500);
    expect((await app.inject('/api/v1/history')).statusCode).toBe(200);
  });

  describe('ocorrências e o período pedido', () => {
    const incidents = async (period: string) =>
      (await app.inject(`/api/v1/incidents?period=${period}`)).json().incidents;
    const rounds = async (count: number, state: ServiceStatusDTO['state']) => {
      for (let i = 0; i < count; i += 1) await round(state);
    };
    /** O começo da queda do `beforeEach`. */
    const startedAt = new Date(START + 2 * STEP).toISOString();

    it('o início não anda com o relógio, mesmo antes do período', async () => {
      await rounds(144, 'DOWN'); // 12 h fora
      const open = { serviceId: 'NFe:MT', startedAt, endedAt: null };
      expect(await incidents('6h')).toMatchObject([open]);
      await round('DOWN');
      expect(await incidents('6h')).toMatchObject([open]);
      expect(await incidents('72h')).toMatchObject([open]);
    });

    it('a queda que terminou dentro do período vem inteira, e a de antes dele fica fora', async () => {
      await rounds(144, 'DOWN');
      await round('OPERATIONAL');
      const endedAt = new Date(at).toISOString();
      await rounds(71, 'OPERATIONAL'); // o fim está a 5h55
      expect(await incidents('6h')).toMatchObject([{ startedAt, endedAt }]);
      await round('OPERATIONAL');
      expect(await incidents('6h')).toEqual([]);
      expect(await incidents('24h')).toMatchObject([{ startedAt, endedAt }]);
    });

    it('com a retenção maior que 72 h, o início é o da queda e o histórico segue com 72 h', async () => {
      const redis = new RedisMock() as unknown as Redis;
      await redis.flushall();
      store = new RedisStatusStore(redis, () => at, 7 * 24 * 60 * 60_000);
      app = await buildApp({ store });
      await round('DOWN');
      const first = at;
      at += 80 * 60 * 60_000;
      await round('DOWN');
      expect(await incidents('6h')).toMatchObject([{ startedAt: new Date(first).toISOString() }]);
      const { segments } = (await app.inject('/api/v1/history')).json();
      expect(segments['NFe:MT']).toEqual([[at, 'DOWN', 109]]);
    });

    it('com o servidor desligado, a queda não ganha as horas que ninguém mediu', async () => {
      const last = at;
      at += 10 * 60 * 60_000;
      await round('OPERATIONAL');
      const endedAt = new Date(last).toISOString();
      expect(await incidents('24h')).toMatchObject([{ startedAt, endedAt }]);
      const history = compactHistoryResponseSchema.parse(
        (await app.inject('/api/v1/history')).json()
      );
      expect(history.segments['NFe:MT']!.slice(-3)).toEqual([
        [START + 2 * STEP, 'DOWN', 109],
        [last + STEP, 'ERROR', null],
        [at, 'OPERATIONAL', 107],
      ]);
    });

    describe('com o serviço fora do painel', () => {
      /** Rodadas em que a fonte só cobre SP, como o Scheduler as grava. */
      const withoutMt = async (count: number) => {
        for (let i = 0; i < count; i += 1) {
          at += STEP;
          await store.saveSnapshot('production', [
            { ...service('OPERATIONAL', at), id: 'NFe:SP', uf: 'SP' },
          ]);
          await store.removeStale('production', at - 60 * 60_000);
        }
      };

      it('a ocorrência continua no /incidents, até a última leitura sair do período', async () => {
        await rounds(144, 'DOWN');
        await withoutMt(14); // 70 min
        expect((await app.inject('/api/v1/status/NFe/MT')).statusCode).toBe(404);
        const open = { serviceId: 'NFe:MT', startedAt, endedAt: null };
        expect(await incidents('24h')).toMatchObject([open]);
        expect(await incidents('6h')).toMatchObject([open]);
        await withoutMt(60);
        expect(await incidents('6h')).toEqual([]);
        expect(await incidents('24h')).toMatchObject([open]);
      });

      it('a série continua no /history e termina "sem dados" depois da última leitura', async () => {
        const last = at;
        await withoutMt(14);
        const { segments } = (await app.inject('/api/v1/history')).json();
        expect(segments['NFe:MT']).toEqual([
          [START + STEP, 'OPERATIONAL', 107],
          [START + 2 * STEP, 'DOWN', 109],
          [last + STEP, 'ERROR', null],
        ]);
        expect(segments['NFe:SP']).toHaveLength(1);
      });
    });
  });
});
