import type { AddressInfo } from 'node:net';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { StatusBroadcaster } from '../../src/realtime/StatusBroadcaster.js';
import type { StatusStore } from '../../src/store/StatusStore.js';

describe('GET /api/v1/stream', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    await app?.close();
    app = undefined;
  });

  it('com um dashboard aberto, a API fecha na hora e limpa a conexão', async () => {
    const broadcaster = new StatusBroadcaster(new RedisMock() as unknown as Redis);
    const unsubscribe = vi.fn();
    vi.spyOn(broadcaster, 'subscribe').mockReturnValue(unsubscribe);
    const clear = vi.spyOn(globalThis, 'clearInterval');
    app = await buildApp({ store: {} as StatusStore, broadcaster });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;

    // Conexão real: o `app.inject()` não mantém o SSE aberto.
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/stream`);
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('event: ready');

    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await reader.read()).done).toBe(true);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalled();
  });
});
