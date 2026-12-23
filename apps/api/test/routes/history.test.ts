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

  it('lê o Redis uma vez por rodada, para o histórico e os incidentes', async () => {
    const read = vi.spyOn(store, 'getHistory');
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
    vi.spyOn(store, 'getHistory').mockRejectedValueOnce(new Error('fora'));
    expect((await app.inject('/api/v1/history')).statusCode).toBe(500);
    expect((await app.inject('/api/v1/history')).statusCode).toBe(200);
  });
});
