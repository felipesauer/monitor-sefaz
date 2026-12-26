import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { renderMetrics } from '../../src/routes/metricsRoute.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const AT = Date.parse('2026-12-26T12:00:00.500Z');

function service(id: string, state: ServiceStatusDTO['state'], latencyMs = 250): ServiceStatusDTO {
  const [document, uf] = id.split(':') as [ServiceStatusDTO['document'], string];
  return {
    id,
    document,
    uf,
    authorizer: uf === 'AC' ? 'SVRS' : uf,
    environment: 'production',
    state,
    cStat: 107,
    xMotivo: null,
    latencyMs,
    error: null,
    checkedAt: new Date(AT).toISOString(),
  };
}

const lines = (text: string, name: string) =>
  text.split('\n').filter((line) => line.startsWith(`${name}{`) || line.startsWith(`${name} `));

describe('GET /metrics', () => {
  let app: FastifyInstance;
  let store: RedisStatusStore;

  beforeEach(async () => {
    const redis = new RedisMock({ db: 2 }) as unknown as Redis;
    await redis.flushall();
    store = new RedisStatusStore(redis, () => AT);
    app = await buildApp({ store, rateLimitMax: 2 });
  });
  afterEach(() => app.close());

  it('antes da primeira rodada, responde 503', async () => {
    expect((await app.inject('/metrics')).statusCode).toBe(503);
  });

  it('traz o estado, o tempo de resposta e a hora da rodada, e conta na cota', async () => {
    await store.saveSnapshot('production', [
      service('NFe:AC', 'OPERATIONAL'),
      service('CTe:SP', 'DOWN', 0),
    ]);
    const res = await app.inject('/metrics');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(lines(res.body, 'monitor_sefaz_service_up').sort()).toEqual([
      'monitor_sefaz_service_up{document="CTe",uf="SP",authorizer="SP"} 0',
      'monitor_sefaz_service_up{document="NFe",uf="AC",authorizer="SVRS"} 1',
    ]);
    expect(lines(res.body, 'monitor_sefaz_service_latency_seconds')).toEqual([
      'monitor_sefaz_service_latency_seconds{document="NFe",uf="AC",authorizer="SVRS"} 0.25',
    ]);
    expect(lines(res.body, 'monitor_sefaz_last_round_timestamp_seconds')).toEqual([
      `monitor_sefaz_last_round_timestamp_seconds ${Math.floor(AT / 1000)}`,
    ]);
    expect((await app.inject('/metrics')).statusCode).toBe(200);
    expect((await app.inject('/metrics')).statusCode).toBe(429);
  });
});

describe('renderMetrics', () => {
  it('o serviço sem leitura fica fora do up, com o estado ERROR em 1', () => {
    const text = renderMetrics([service('NFe:MT', 'ERROR')], AT);
    expect(lines(text, 'monitor_sefaz_service_up')).toEqual([]);
    expect(lines(text, 'monitor_sefaz_service_latency_seconds')).toEqual([]);
    const on = lines(text, 'monitor_sefaz_service_state').filter((line) => line.endsWith(' 1'));
    expect(on).toEqual([
      'monitor_sefaz_service_state{document="NFe",uf="MT",authorizer="MT",state="ERROR"} 1',
    ]);
  });

  it('contingência conta como no ar, e instável não', () => {
    const text = renderMetrics(
      [service('NFe:MT', 'CONTINGENCY'), service('NFe:SP', 'SLOWDOWN')],
      AT
    );
    expect(lines(text, 'monitor_sefaz_service_up').map((line) => line.slice(-1))).toEqual([
      '1',
      '0',
    ]);
  });

  it('todo o texto segue a gramática do formato, com escape nos rótulos', () => {
    const odd = { ...service('NFe:MT', 'OPERATIONAL'), authorizer: 'a"b\\c\nd' };
    const text = renderMetrics([odd], AT);
    expect(text.endsWith('\n')).toBe(true);
    const sample =
      /^[a-z_]+(\{[a-z]+="(\\["\\n]|[^"\\\n])*"(,[a-z]+="(\\["\\n]|[^"\\\n])*")*\})? [\d.]+$/;
    for (const line of text.trimEnd().split('\n'))
      if (!/^# (HELP [a-z_]+ .+|TYPE [a-z_]+ gauge)$/.test(line)) expect(line).toMatch(sample);
    expect(text).toContain('authorizer="a\\"b\\\\c\\nd"');
  });
});
