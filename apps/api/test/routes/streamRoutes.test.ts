import type { AddressInfo } from 'node:net';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { StatusBroadcaster } from '../../src/realtime/StatusBroadcaster.js';
import { MAX_STREAMS_PER_IP } from '../../src/routes/streamRoutes.js';
import { UPDATES_CHANNEL, type StatusStore } from '../../src/store/StatusStore.js';

describe('GET /api/v1/stream', () => {
  let app: FastifyInstance | undefined;

  /** API numa porta real (o `app.inject()` não mantém o SSE aberto) e a URL do fluxo. */
  const listen = async (broadcaster: StatusBroadcaster, rateLimitMax = 0) => {
    app = await buildApp({ store: {} as StatusStore, broadcaster, rateLimitMax });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    return `http://127.0.0.1:${port}/api/v1/stream`;
  };
  const read = async (reader: ReadableStreamDefaultReader<Uint8Array>) =>
    new TextDecoder().decode((await reader.read()).value);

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
    const url = await listen(broadcaster);

    const reader = (await fetch(url)).body!.getReader();
    expect(await read(reader)).toContain('event: ready');

    const started = Date.now();
    await app!.close();
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await reader.read()).done).toBe(true);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalled();
  });

  it('aberto de outra origem, leva os headers do CORS e entrega os eventos', async () => {
    const redis = new RedisMock() as unknown as Redis;
    const broadcaster = new StatusBroadcaster(redis.duplicate() as unknown as Redis);
    await broadcaster.start();
    const url = await listen(broadcaster, 100);

    const response = await fetch(url, { headers: { Origin: 'https://painel.exemplo' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://painel.exemplo');
    expect(response.headers.get('vary')).toContain('Origin');
    expect(response.headers.get('x-ratelimit-remaining')).toBe('99');
    expect(response.headers.get('content-type')).toBe('text/event-stream');

    const reader = response.body!.getReader();
    expect(await read(reader)).toContain('event: ready');
    const services = [{ id: 'NFe:MT', state: 'DOWN' }];
    await redis.publish(UPDATES_CHANNEL, JSON.stringify({ environment: 'production', services }));
    expect(await read(reader)).toBe(`event: update\ndata: ${JSON.stringify(services)}\n\n`);
  });

  it('HEAD responde e termina, sem abrir um fluxo', async () => {
    const broadcaster = new StatusBroadcaster(new RedisMock() as unknown as Redis);
    const subscribe = vi.spyOn(broadcaster, 'subscribe');
    const url = await listen(broadcaster);
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(2000) });
    expect(response.status).toBe(404);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('recusa conexões acima do teto por IP e libera a vaga de quem sai', async () => {
    const url = await listen(new StatusBroadcaster(new RedisMock() as unknown as Redis));
    const clients = Array.from({ length: MAX_STREAMS_PER_IP }, () => new AbortController());
    // Guardadas até o fim: o fetch do Node fecha a conexão de uma resposta que o GC recolhe.
    const responses: Response[] = [];
    for (const { signal } of clients) responses.push(await fetch(url, { signal }));
    expect(responses.map(({ status }) => status)).toEqual(clients.map(() => 200));

    const refused = await fetch(url);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      message: `Limite de ${MAX_STREAMS_PER_IP} conexões por IP`,
    });

    clients[0]!.abort();
    await vi.waitFor(async () => expect((await fetch(url)).status).toBe(200));
    for (const client of clients) client.abort();
    expect(responses).toHaveLength(MAX_STREAMS_PER_IP);
  });
});
