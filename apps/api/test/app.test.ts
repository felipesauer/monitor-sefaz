import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { StatusStore } from '../src/store/StatusStore.js';

function createEmptyStore(): StatusStore {
  return {
    saveSnapshot: async () => {},
    getSnapshot: async () => [],
    getService: async () => null,
    getHistory: async () => [],
    publishUpdates: async () => {},
  };
}

describe('buildApp (rate limit)', () => {
  let webDistDir: string;
  let app: FastifyInstance | undefined;

  beforeEach(() => {
    webDistDir = mkdtempSync(join(tmpdir(), 'monitor-sefaz-web-'));
    mkdirSync(join(webDistDir, 'assets'), { recursive: true });
    writeFileSync(join(webDistDir, 'index.html'), '<!doctype html><html><body>ok</body></html>');
    writeFileSync(join(webDistDir, 'assets', 'app.js'), 'console.log("ok");');
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
    rmSync(webDistDir, { recursive: true, force: true });
  });

  it('não limita arquivos estáticos do dashboard nem consome a cota da API', async () => {
    app = await buildApp({
      store: createEmptyStore(),
      rateLimitMax: 2,
      webDistDir,
    });

    for (let i = 0; i < 5; i++) {
      const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
      expect(asset.statusCode).toBe(200);
    }

    const assetWithApiQuery = await app.inject({
      method: 'GET',
      url: '/assets/app.js?from=/api/',
    });
    expect(assetWithApiQuery.statusCode).toBe(200);

    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);

    const spaFallback = await app.inject({ method: 'GET', url: '/status/sp' });
    expect(spaFallback.statusCode).toBe(200);

    const firstApi = await app.inject({ method: 'GET', url: '/api/v1/health' });
    const secondApi = await app.inject({ method: 'GET', url: '/api/v1/status?x=1' });
    expect(firstApi.statusCode).toBe(200);
    expect(secondApi.statusCode).toBe(200);
  });

  it('retorna 429 ao exceder rateLimitMax em rotas /api/v1', async () => {
    app = await buildApp({
      store: createEmptyStore(),
      rateLimitMax: 2,
      webDistDir,
    });

    const first = await app.inject({ method: 'GET', url: '/api/v1/health' });
    const second = await app.inject({ method: 'GET', url: '/api/v1/health?check=1' });
    const third = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(429);

    // Estáticos continuam respondendo 200 mesmo com a cota da API esgotada.
    const asset = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(asset.statusCode).toBe(200);
  });

  it('conta na cota a rota da API pedida com a URL codificada', async () => {
    app = await buildApp({
      store: createEmptyStore(),
      rateLimitMax: 2,
      webDistDir,
    });

    const first = await app.inject({ method: 'GET', url: '/%61pi/v1/health' });
    const second = await app.inject({ method: 'GET', url: '/ap%69/v1/health' });
    const third = await app.inject({ method: 'GET', url: '/%61pi/v1/health' });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(429);
  });

  it('desativa o rate limit para /api/v1 quando rateLimitMax é 0', async () => {
    app = await buildApp({
      store: createEmptyStore(),
      rateLimitMax: 0,
      webDistDir,
    });

    for (let i = 0; i < 5; i++) {
      const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(response.statusCode).toBe(200);
    }
  });
});
