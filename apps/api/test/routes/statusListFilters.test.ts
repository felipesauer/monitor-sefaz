import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import {
  DocumentType,
  statusSnapshotSchema,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const AT = 1_000_000;

const service = (document: DocumentType, uf: string): ServiceStatusDTO => ({
  id: `${document}:${uf}`,
  document,
  uf,
  authorizer: uf,
  environment: 'production',
  state: 'OPERATIONAL',
  cStat: 107,
  xMotivo: 'ok',
  latencyMs: 100,
  error: null,
  checkedAt: new Date(AT).toISOString(),
});

const services = [
  service(DocumentType.NFe, 'SP'),
  service(DocumentType.NFe, 'MG'),
  service(DocumentType.CTe, 'SP'),
  service(DocumentType.CTe, 'MT'),
  service(DocumentType.NFCe, 'MG'),
];

describe('GET /api/v1/status com listas de filtros', () => {
  let app: FastifyInstance;
  let redis: Redis;

  beforeEach(async () => {
    redis = new RedisMock({ db: 1 }) as unknown as Redis;
    const store = new RedisStatusStore(redis, () => AT);
    await store.saveSnapshot('production', services);
    app = await buildApp({ store });
  });

  afterEach(async () => {
    await app.close();
    redis.disconnect();
  });

  it.each([
    ['', services.map((s) => s.id)],
    ['uf=SP', ['NFe:SP', 'CTe:SP']],
    ['uf=SP,MG', ['NFe:SP', 'NFe:MG', 'CTe:SP', 'NFCe:MG']],
    ['document=nfe,cte', ['NFe:SP', 'NFe:MG', 'CTe:SP', 'CTe:MT']],
    ['uf=sp,%20mg&document=NF-e,CT-e', ['NFe:SP', 'NFe:MG', 'CTe:SP']],
    ['uf=SP&uf=MG&document=nfe&document=cte', ['NFe:SP', 'NFe:MG', 'CTe:SP']],
    ['uf=SP,sp&uf=MG&document=NFe,nf-e', ['NFe:SP', 'NFe:MG']],
    ['uf=AC,AL&document=nfe,cte', []],
  ])('filtra %s sem duplicar serviços', async (query, expected) => {
    const response = await app.inject(`/api/v1/status?${query}`);
    expect(response.statusCode).toBe(200);
    const snapshot = statusSnapshotSchema.parse(response.json());
    expect(snapshot.services.map((s) => s.id).sort()).toEqual([...expected].sort());
    expect(snapshot.environment).toBe('production');
    expect(snapshot.generatedAt).toBe(new Date(AT).toISOString());
  });

  it.each([
    ['uf=SP,XX', 'uf', 'XX'],
    ['uf=SP&uf=XX', 'uf', 'XX'],
    ['uf=SP,,MG', 'uf', '(vazio)'],
    ['uf=SP,', 'uf', '(vazio)'],
    ['document=nfe,rps,cte', 'document', 'rps'],
    ['document=nfe&document=', 'document', '(vazio)'],
  ])('recusa o pedido inteiro quando %s contém item inválido', async (query, path, invalid) => {
    const response = await app.inject(`/api/v1/status?${query}`);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: 'Parâmetro inválido',
      issues: [{ path, message: expect.stringContaining(invalid) }],
    });
  });

  it('o alias /data/status.json aceita os mesmos filtros', async () => {
    const response = await app.inject('/data/status.json?uf=SP,MG&document=nf-e,ct-e');
    expect(response.statusCode).toBe(200);
    const snapshot = statusSnapshotSchema.parse(response.json());
    expect(snapshot.services.map((s) => s.id).sort()).toEqual(['CTe:SP', 'NFe:MG', 'NFe:SP']);
  });
});
