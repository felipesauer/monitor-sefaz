import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { StatusBroadcaster } from '../src/realtime/StatusBroadcaster.js';
import {
  connectRedis,
  connectSubscriber,
  REDIS_COMMAND_TIMEOUT_MS,
} from '../src/store/connectRedis.js';
import { RedisStatusStore } from '../src/store/RedisStatusStore.js';

/** Redis falso: aceita a conexão, responde OK a tudo e emudece quando `silent` vira true. */
class FakeRedisServer {
  public silent = false;
  private readonly sockets = new Set<Socket>();
  private readonly server: Server = createServer((socket) => {
    this.sockets.add(socket);
    socket.on('error', () => {});
    socket.on('data', (data) => {
      if (this.silent) return;
      const commands = data.toString().match(/^\*\d+\r$/gm)?.length ?? 0;
      socket.write('+OK\r\n'.repeat(commands));
    });
  });

  public async listen(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `redis://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  public async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

describe('API com o Redis fora', () => {
  const fake = { server: null as FakeRedisServer | null };
  let app: FastifyInstance | undefined;
  let redis: Redis | undefined;

  const start = async (url: string, onError: (message: string) => void = () => {}) => {
    redis = connectRedis(url, onError);
    app = await buildApp({ store: new RedisStatusStore(redis) });
    return app;
  };

  afterEach(async () => {
    await app?.close();
    redis?.disconnect();
    await fake.server?.close();
    fake.server = null;
  });

  const paths = [
    '/api/v1/ready',
    '/api/v1/status',
    '/api/v1/summary',
    '/api/v1/status/NFe/MT',
    '/api/v1/incidents',
    '/api/v1/services/NFe%3AMT/history',
    '/api/v1/services/NFe%3AMT/uptime',
  ];

  it('sem conexão, as rotas de dados respondem 503 na hora, e a prova de vida, 200', async () => {
    const server = new FakeRedisServer();
    const url = await server.listen();
    await server.close(); // porta fechada
    const onError = vi.fn();
    const api = await start(url, onError);

    const started = Date.now();
    for (const path of paths) {
      const res = await api.inject(path);
      expect(res.statusCode, path).toBe(503);
      expect(res.json().message).toContain('Redis indisponível');
    }
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await api.inject('/api/v1/health')).statusCode).toBe(200);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  });

  it('com o Redis conectado e mudo, responde 503 no prazo do comando', async () => {
    fake.server = new FakeRedisServer();
    const api = await start(await fake.server.listen());
    await vi.waitFor(async () =>
      expect((await api.inject('/api/v1/ready')).json()).toEqual({ status: 'ok' })
    );

    fake.server.silent = true;
    const started = Date.now();
    const codes = await Promise.all(paths.map(async (p) => (await api.inject(p)).statusCode));
    expect(codes).toEqual(paths.map(() => 503));
    expect(Date.now() - started).toBeLessThan(REDIS_COMMAND_TIMEOUT_MS + 1000);
  });

  it('o broadcaster encerra sem esperar o Redis', async () => {
    const server = new FakeRedisServer();
    const url = await server.listen();
    await server.close();
    const broadcaster = new StatusBroadcaster(connectSubscriber(url, () => {}));
    const starting = broadcaster.start();
    broadcaster.stop();
    await expect(starting).rejects.toThrow('Connection is closed');
  });
});
