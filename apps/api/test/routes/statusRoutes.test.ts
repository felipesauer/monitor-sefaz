import { describe, it, expect, beforeEach } from 'vitest';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import {
  statusSnapshotSchema,
  summarySchema,
  historyResponseSchema,
  uptimeResponseSchema,
  incidentSchema,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const services: ServiceStatusDTO[] = [
  {
    id: 'NFe:SP',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: 'ok',
    latencyMs: 100,
    error: null,
    checkedAt: '2026-06-02T11:00:00.000Z',
  },
  {
    id: 'NFe:MT',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'MT',
    authorizer: 'MT',
    environment: 'production',
    state: 'DOWN',
    cStat: 109,
    xMotivo: 'parado',
    latencyMs: 50,
    error: null,
    checkedAt: '2026-06-02T11:00:00.000Z',
  },
];

describe('statusRoutes', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    const redis = new RedisMock() as unknown as Redis;
    const store = new RedisStatusStore(redis, () => 1_000_000);
    await store.saveSnapshot('production', services);
    app = await buildApp({ store });
  });

  it('GET /api/v1/health responde ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('GET /api/v1/status retorna snapshot válido conforme schema', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/status?env=production' });
    expect(res.statusCode).toBe(200);
    const parsed = statusSnapshotSchema.parse(res.json());
    expect(parsed.services).toHaveLength(2);
  });

  it('generatedAt é a hora da última rodada, e não a do pedido', async () => {
    for (const path of ['/api/v1/status', '/api/v1/summary']) {
      const res = await app.inject(path);
      expect(res.json().generatedAt, path).toBe(new Date(1_000_000).toISOString());
    }
  });

  it('sem rodada gravada, responde 503 em vez de um painel vazio e em dia', async () => {
    const paths = ['status', 'summary', 'history', 'incidents'].map((p) => `/api/v1/${p}`);
    for (const path of paths) {
      const res = await app.inject(`${path}?env=homologation`);
      expect(res.statusCode, path).toBe(503);
      expect(res.json().message).toBe('Ainda não há rodada gravada de homologation');
    }
  });

  it('GET /api/v1/status filtra por UF', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/status?uf=SP' });
    const parsed = statusSnapshotSchema.parse(res.json());
    expect(parsed.services).toHaveLength(1);
    expect(parsed.services[0]?.uf).toBe('SP');
  });

  it.each([
    ['uf=mt', ['NFe:MT']],
    ['uf=%20mt%20', ['NFe:MT']],
    ['document=NFe', ['NFe:SP', 'NFe:MT']],
    ['document=nfe', ['NFe:SP', 'NFe:MT']],
    ['uf=mt&document=NF-e', ['NFe:MT']],
    ['uf=mt&document=NFC-e', []],
    ['uf=AC', []],
  ])('GET /api/v1/status aceita filtro %s', async (query, expected) => {
    const res = await app.inject(`/api/v1/status?${query}`);
    expect(res.statusCode).toBe(200);
    const parsed = statusSnapshotSchema.parse(res.json());
    expect(parsed.services.map((service) => service.id).sort()).toEqual([...expected].sort());
    expect(parsed.generatedAt).toBe(new Date(1_000_000).toISOString());
  });

  it.each([
    ['uf=XX', 'uf', 'use a sigla do estado, como MT ou SP'],
    ['uf=', 'uf', 'use a sigla do estado, como MT ou SP'],
    ['uf=Brasil', 'uf', 'use a sigla do estado, como MT ou SP'],
    ['document=', 'document', 'use NFe, NFCe'],
    ['document=rps', 'document', 'use NFe, NFCe'],
  ])('GET /api/v1/status recusa filtro %s com orientação', async (query, path, message) => {
    const res = await app.inject(`/api/v1/status?${query}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      message: 'Parâmetro inválido',
      issues: [{ path, message: expect.stringContaining(message) }],
    });
  });

  it('GET /api/v1/summary agrega disponibilidade conforme schema', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/summary' });
    const parsed = summarySchema.parse(res.json());
    expect(parsed.total).toBe(2);
    expect(parsed.operational).toBe(1);
    expect(parsed.availability).toBe(50);
    expect(parsed.byDocument.find((g) => g.key === 'NFe')?.total).toBe(2);
  });

  it('GET /api/v1/services/:id/history retorna série conforme schema', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/services/NFe%3ASP/history?period=24h',
    });
    const parsed = historyResponseSchema.parse(res.json());
    expect(parsed.id).toBe('NFe:SP');
    expect(parsed.points.length).toBeGreaterThanOrEqual(1);
  });

  it('GET de serviço inexistente responde 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/status/NFe/ZZ' });
    expect(res.statusCode).toBe(404);
  });

  it('GET /api/v1/status/:document/:uf normaliza document/uf minúsculos', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/status/nfe/sp' });
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe('NFe:SP');
  });

  it('GET /api/v1/services/:id/uptime retorna uptime conforme schema', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/services/NFe%3ASP/uptime?period=24h',
    });
    const parsed = uptimeResponseSchema.parse(res.json());
    expect(parsed.id).toBe('NFe:SP');
    expect(parsed.uptime).toBe(100); // único ponto é OPERATIONAL
    expect(parsed.totalChecks).toBe(1);
  });

  it('GET /api/v1/incidents retorna lista conforme schema', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/incidents?period=24h' });
    const body = z
      .object({ period: z.string(), incidents: z.array(incidentSchema) })
      .parse(res.json());
    expect(Array.isArray(body.incidents)).toBe(true);
  });

  it('parâmetro fora do contrato responde 400 e diz qual é', async () => {
    const urls = {
      '/api/v1/status?env=xyz': 'env',
      '/api/v1/status?document=foo': 'document',
      '/api/v1/status/NFe/SP?env=xyz': 'env',
      '/api/v1/summary?env=xyz': 'env',
      '/api/v1/incidents?period=99h': 'period',
      '/api/v1/services/NFe%3ASP/history?period=99h': 'period',
      '/api/v1/services/NFe%3ASP/uptime?period=99h': 'period',
    };
    for (const [url, path] of Object.entries(urls)) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(400);
      expect(res.json().message).toBe('Parâmetro inválido');
      expect(res.json().issues[0].path).toBe(path);
    }
  });

  it('série e disponibilidade aceitam o id em qualquer caixa e respondem com o canônico', async () => {
    for (const route of ['history', 'uptime']) {
      const res = await app.inject(`/api/v1/services/nfe:sp/${route}`);
      expect(res.statusCode, route).toBe(200);
      expect(res.json().id).toBe('NFe:SP');
    }
  });

  it('serviço que não existe responde 404, e não 0% de disponibilidade', async () => {
    for (const id of ['NFe:ZZ', 'XYZ:SP', 'NFe', '%25']) {
      for (const route of ['history', 'uptime']) {
        const res = await app.inject(`/api/v1/services/${id}/${route}`);
        expect(res.statusCode, `${id} ${route}`).toBe(404);
        expect(res.json()).toEqual({ message: 'Serviço não encontrado' });
      }
    }
  });

  it('serviço conhecido sem leitura no período tem a série vazia, e não 404', async () => {
    let now = 1_000_000;
    const redis = new RedisMock() as unknown as Redis;
    const store = new RedisStatusStore(redis, () => now);
    await store.saveSnapshot('production', services);
    now += 7 * 60 * 60_000;
    const later = await buildApp({ store });
    const res = await later.inject('/api/v1/services/NFe:SP/history?period=6h');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: 'NFe:SP', period: '6h', points: [] });
  });

  it('erro que não é de parâmetro continua 500', async () => {
    const broken = new RedisStatusStore(new RedisMock() as unknown as Redis);
    broken.getSnapshot = () => Promise.reject(new Error('Redis fora'));
    const failing = await buildApp({ store: broken });
    const res = await failing.inject({ method: 'GET', url: '/api/v1/status' });
    expect(res.statusCode).toBe(500);
  });
});
