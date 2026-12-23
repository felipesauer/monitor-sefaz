import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import { beforeEach, describe, expect, it } from 'vitest';
import { BatchChecker, CatalogAuthorizerRegistry, CheckerFactory } from '@monitor-sefaz/core';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import type { Notifier } from '@monitor-sefaz/notifier';
import { buildApp } from '../../src/app.js';
import { Scheduler } from '../../src/scheduler/Scheduler.js';
import { SoapStatusSource } from '../../src/sources/SoapStatusSource.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const MIN = 60_000;
const START = Date.parse('2026-12-23T10:00:00.000Z');
/** Resposta da NF-e: nos outros documentos ela não vale, e a leitura falha. */
const OPERATIONAL = '<retConsStatServ><cStat>107</cStat></retConsStatServ>';

describe('rodada SOAP sem nenhuma leitura', () => {
  let redis: Redis;

  beforeEach(async () => {
    redis = new RedisMock() as unknown as Redis;
    await redis.flushall();
  });

  /** O modo SOAP inteiro, com o cliente HTTP trocado: `readable` diz quantas consultas passam. */
  function setup() {
    const state = { now: START, readable: Infinity };
    const events: NotificationEventDTO[] = [];
    const errors: string[] = [];
    let calls = 0;
    const checker = CheckerFactory.create({
      client: {
        post: async () => {
          if (calls++ >= state.readable) throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
          return { body: OPERATIONAL, status: 200, latencyMs: 10 };
        },
      },
      options: { now: () => state.now },
    });
    const store = new RedisStatusStore(redis, () => state.now);
    const scheduler = new Scheduler(
      new SoapStatusSource(new BatchChecker(checker, 5), new CatalogAuthorizerRegistry()),
      store,
      { cronExpression: '*/5 * * * *', environments: ['production'] },
      { info: () => {}, error: (message) => errors.push(message) },
      {
        enabled: true,
        deliveriesFor: () => [],
        notify: async (list: NotificationEventDTO[]) => {
          events.push(...list);
          return { sent: list.length, failed: 0 };
        },
      } as unknown as Notifier,
      () => state.now
    );
    const round = async (readable: number) => {
      state.now += 5 * MIN;
      state.readable = readable;
      calls = 0;
      await scheduler.runAll();
    };
    return { state, events, errors, store, round };
  }

  it('mantém o último estado no Redis, e a coleta parada é avisada em 30 minutos', async () => {
    const { events, errors, store, round } = setup();
    await round(Infinity);
    const before = await store.getSnapshot('production');
    expect(before.some((s) => s.state === 'OPERATIONAL')).toBe(true);

    for (let i = 0; i < 5; i += 1) await round(0);
    expect(events).toEqual([]);
    await round(0);
    expect(events).toMatchObject([
      { type: 'COLLECTION_STALE', payload: { environment: 'production', minutesSince: 30 } },
    ]);

    expect(await store.getSnapshot('production')).toEqual(before);
    const app = await buildApp({ store });
    expect((await app.inject('/api/v1/status')).json().generatedAt).toBe(
      new Date(START + 5 * MIN).toISOString()
    );
    await app.close();
    expect(errors[0]).toBe(
      `Rodada de production [soap] sem nenhuma leitura: ${before.length} serviços falharam ` +
        '(Host não encontrado). Nada foi gravado.'
    );
  });

  it('com uma leitura só, a rodada vale: autorizador que falha é normal', async () => {
    const { state, errors, store, round } = setup();
    await round(1);
    expect(errors).toEqual([]);
    expect(await store.getLastRoundAt('production')).toBe(state.now);
  });
});
