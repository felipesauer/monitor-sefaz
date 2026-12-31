import { describe, expect, it } from 'vitest';
import { nfseFileSchema } from '@monitor-sefaz/contracts';
import { buildApp } from '../../src/app.js';
import { NfseMonitor } from '../../src/services/NfseMonitor.js';
import type { StatusStore } from '../../src/store/StatusStore.js';
import { FINE, NO_ROUTE, measuring, memoryNfseStore } from '../helpers/nfse.js';

const store = { getLastRoundAt: async () => null } as unknown as StatusStore;

describe('rotas da NFS-e Nacional', () => {
  it('antes da primeira medição, a API responde 503 e o arquivo 404', async () => {
    const app = await buildApp({ store, nfseStore: memoryNfseStore() });
    const api = await app.inject({ method: 'GET', url: '/api/v1/nfse' });
    expect(api.statusCode).toBe(503);
    expect(api.json()).toEqual({ message: 'Ainda não há medição da NFS-e Nacional' });
    expect((await app.inject({ method: 'GET', url: '/data/nfse.json' })).statusCode).toBe(404);
    await app.close();
  });

  it.each([
    ['no ar', FINE, 'online', undefined],
    ['sem internet', NO_ROUTE, 'offline', true],
  ])(
    '%s: serve a medição da instalação no formato do site oficial, nos dois endereços',
    async (_, probe, status, unread) => {
      const nfseStore = memoryNfseStore();
      const monitor = new NfseMonitor(
        nfseStore,
        () => {},
        measuring(() => probe)
      );
      await monitor.record(await monitor.check(), '2026-12-31T12:00:00.000Z');
      const app = await buildApp({ store, nfseStore });
      for (const url of ['/api/v1/nfse', '/data/nfse.json', '/api/v1/nfse/?env=production']) {
        const res = await app.inject({ method: 'GET', url });
        expect(res.statusCode).toBe(200);
        const file = nfseFileSchema.parse(res.json());
        expect(file.services.map((s) => s.id)).toEqual([
          'sefin',
          'adn',
          'sefin-restrita',
          'adn-restrita',
        ]);
        expect(file.services[0]).toMatchObject({ status });
        expect(file.services[0]?.unread).toBe(unread);
      }
      await app.close();
    }
  );

  it('recusa os filtros de UF e documento, como a API pública', async () => {
    const app = await buildApp({ store, nfseStore: memoryNfseStore() });
    const uf = await app.inject({ method: 'GET', url: '/api/v1/nfse?uf=MT' });
    expect(uf.statusCode).toBe(400);
    expect(uf.json().issues).toEqual([
      { path: 'uf', message: 'a NFS-e Nacional é uma só para o país: não há filtro uf' },
    ]);
    const doc = await app.inject({ method: 'GET', url: '/data/nfse.json?doc=nfe' });
    expect(doc.statusCode).toBe(400);
    await app.close();
  });

  it('com a medição desligada, as rotas não existem', async () => {
    const app = await buildApp({ store });
    expect((await app.inject({ method: 'GET', url: '/api/v1/nfse' })).statusCode).toBe(404);
    await app.close();
  });
});
