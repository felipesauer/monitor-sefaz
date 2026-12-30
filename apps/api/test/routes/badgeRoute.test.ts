import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

function service(id: string, state: ServiceStatusDTO['state']): ServiceStatusDTO {
  const [document, uf] = id.split(':') as [ServiceStatusDTO['document'], string];
  return {
    id,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: 107,
    xMotivo: null,
    latencyMs: 250,
    error: null,
    checkedAt: new Date().toISOString(),
  };
}

describe('GET /api/v1/badge', () => {
  let app: FastifyInstance;
  let store: RedisStatusStore;
  let roundAt: number;

  beforeEach(async () => {
    const redis = new RedisMock({ db: 3 }) as unknown as Redis;
    await redis.flushall();
    roundAt = Date.now();
    store = new RedisStatusStore(redis, () => roundAt);
    app = await buildApp({ store });
  });
  afterEach(() => app.close());

  const save = () =>
    store.saveSnapshot('production', [service('NFe:MT', 'OPERATIONAL'), service('CTe:MT', 'DOWN')]);

  it('desenha o pior estado da UF e o de um documento', async () => {
    await save();
    const uf = await app.inject('/api/v1/badge/MT.svg');
    expect(uf.statusCode).toBe(200);
    expect(uf.headers['content-type']).toBe('image/svg+xml; charset=utf-8');
    expect(uf.headers['cache-control']).toBe('public, max-age=300');
    expect(uf.body).toContain('aria-label="SEFAZ-MT: fora do ar"');
    const nfe = await app.inject('/api/v1/badge/nf-e/mt.svg/?t=1');
    expect(nfe.body).toContain('aria-label="SEFAZ-MT NF-e: no ar"');
  });

  it('com a leitura de mais de 20 minutos, diz "desatualizado"', async () => {
    roundAt -= 21 * 60_000;
    await save();
    expect((await app.inject('/api/v1/badge/MT.svg')).body).toContain('SEFAZ-MT: desatualizado');
  });

  it('sem rodada gravada ou com o Redis fora, a imagem diz "sem dados"', async () => {
    const empty = await app.inject('/api/v1/badge/MT.svg');
    expect(empty.statusCode).toBe(200);
    expect(empty.body).toContain('SEFAZ-MT: sem dados');
    expect(empty.headers['cache-control']).toBe('public, max-age=60');

    await save();
    vi.spyOn(store, 'getSnapshot').mockRejectedValue(new Error('Redis fora'));
    const down = await app.inject('/api/v1/badge/MT.svg');
    expect(down.statusCode).toBe(200);
    expect(down.body).toContain('SEFAZ-MT: sem dados');
  });

  it('UF, documento ou endereço que não existe responde 404', async () => {
    const messages = await Promise.all(
      ['XX.svg', 'rps/MT.svg', 'MT.png'].map(async (path) => {
        const res = await app.inject(`/api/v1/badge/${path}`);
        expect(res.statusCode).toBe(404);
        return res.json<{ message: string }>().message;
      })
    );
    expect(messages).toEqual([
      'UF desconhecida: XX',
      'documento desconhecido: rps',
      'endereço não encontrado',
    ]);
  });
});
