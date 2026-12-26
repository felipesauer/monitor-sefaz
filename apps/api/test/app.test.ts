import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { StatusStore } from '../src/store/StatusStore.js';

function createEmptyStore(): StatusStore {
  return {
    ping: async () => {},
    saveSnapshot: async () => {},
    getSnapshot: async () => [],
    getLastRoundAt: async () => 0,
    removeStale: async () => [],
    getService: async () => null,
    getHistory: async () => [],
    getStoredHistory: async () => ({}),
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

  it('arquivo de dados que a API não serve responde 404, e não o index.html', async () => {
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2, webDistDir });
    for (const url of ['/data/news.json', '/data/pdf/x.pdf']) {
      expect((await app.inject(url)).statusCode).toBe(404);
    }
  });

  it('arquivo que não existe responde 404, e não o index.html', async () => {
    app = await buildApp({ store: createEmptyStore(), webDistDir });
    const urls = ['/feed.xml', '/sefaz-sp/feed.xml', '/feed%2Exml', '/badges/sp.json'];
    for (const url of [...urls, '/assets/antigo.js', '/feed.xml?x=1']) {
      const res = await app.inject(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.json(), url).toEqual({ message: 'endereço não encontrado' });
    }
  });

  it('o site e a API saem com os cabeçalhos de segurança, e o quadro abre em outras páginas', async () => {
    writeFileSync(join(webDistDir, 'embed.html'), '<!doctype html><html><body>ok</body></html>');
    app = await buildApp({ store: createEmptyStore(), webDistDir });
    for (const url of ['/', '/embed.html', '/assets/app.js', '/api/v1/health', '/nao-existe.js']) {
      const { headers } = await app.inject(url);
      expect(headers['x-content-type-options'], url).toBe('nosniff');
      expect(headers['referrer-policy'], url).toBe('strict-origin-when-cross-origin');
      expect(headers['x-frame-options'], url).toBeUndefined();
      expect(headers['content-security-policy'], url).toBeUndefined();
    }
  });

  it('só GET e HEAD abrem o site; as páginas seguem abrindo', async () => {
    app = await buildApp({ store: createEmptyStore(), webDistDir });
    for (const url of ['/mcp', '/', '/sefaz-sp']) {
      expect((await app.inject({ method: 'POST', url })).statusCode, url).toBe(404);
    }
    for (const method of ['GET', 'HEAD'] as const) {
      for (const url of ['/', '/sefaz-sp', '/status/sp', '/sefaz-sp?versao=1.2']) {
        const res = await app.inject({ method, url });
        expect(res.statusCode, `${method} ${url}`).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
      }
    }
  });

  it('na API, a barra no final não muda a resposta; no site, a pasta abre a página dela', async () => {
    mkdirSync(join(webDistDir, 'agenda'), { recursive: true });
    writeFileSync(join(webDistDir, 'agenda', 'index.html'), 'página da agenda');
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 3, webDistDir });
    const health = await app.inject('/api/v1/health/');
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok' });
    expect((await app.inject('/data/status.json/')).json()).toHaveProperty('services');
    const page = await app.inject('/agenda/');
    expect(page.statusCode).toBe(200);
    expect(page.body).toBe('página da agenda');
    // Com a barra, a rota conta na mesma cota.
    expect((await app.inject('/api/v1/health/')).statusCode).toBe(200);
    expect((await app.inject('/api/v1/health/')).statusCode).toBe(429);
  });

  it('os dados do Redis em /data/ contam na cota, como as rotas da API', async () => {
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2, webDistDir });
    const urls = ['/data/status.json', '/api/v1/status', '/data/status.json'];
    const codes = [];
    for (const url of urls) codes.push((await app.inject(url)).statusCode);
    expect(codes).toEqual([200, 200, 429]);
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

  const statusesFrom = async (ips: string[], remoteAddress?: string) => {
    const codes: number[] = [];
    for (const ip of ips) {
      const res = await app!.inject({
        method: 'GET',
        url: '/api/v1/status',
        headers: { 'x-forwarded-for': ip },
        ...(remoteAddress ? { remoteAddress } : {}),
      });
      codes.push(res.statusCode);
    }
    return codes;
  };

  it('sem proxy confiável, ignora o X-Forwarded-For', async () => {
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2 });
    expect(await statusesFrom(['1.1.1.1', '2.2.2.2', '3.3.3.3'])).toEqual([200, 200, 429]);
  });

  it.each(['uniquelocal', '10.0.0.0/8'])(
    'atrás de um proxy confiável (%s), cada visitante tem a sua cota',
    async (trustProxy) => {
      app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2, trustProxy });
      const ips = ['1.1.1.1', '2.2.2.2', '1.1.1.1', '2.2.2.2', '1.1.1.1'];
      expect(await statusesFrom(ips, '10.0.0.5')).toEqual([200, 200, 200, 200, 429]);
    }
  );

  it('um visitante não escapa inventando IPs antes do que o proxy escreveu', async () => {
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2, trustProxy: '10.0.0.0/8' });
    const forged = ['7.7.7.1, 1.1.1.1', '7.7.7.2, 1.1.1.1', '7.7.7.3, 1.1.1.1'];
    expect(await statusesFrom(forged, '10.0.0.5')).toEqual([200, 200, 429]);
  });

  it('quem não vem do proxy da lista tem o X-Forwarded-For ignorado', async () => {
    app = await buildApp({ store: createEmptyStore(), rateLimitMax: 2, trustProxy: '10.0.0.0/8' });
    const ips = ['1.1.1.1', '2.2.2.2', '3.3.3.3'];
    expect(await statusesFrom(ips, '203.0.113.9')).toEqual([200, 200, 429]);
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
