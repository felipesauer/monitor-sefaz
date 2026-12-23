import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, vi } from 'vitest';
import { DISPATCH_TIMEOUT_MS, dispatchCollect, dispatchWorkflow } from '../src/dispatch.js';

const env = { GITHUB_DISPATCH_TOKEN: 'tok', GITHUB_REPOSITORY: 'dono/repo' };

describe('dispatchCollect', () => {
  it('pede ao GitHub uma execução do collect.yml no main', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const result = await dispatchCollect(env, fetchImpl as unknown as typeof fetch);

    expect(result).toEqual({ ok: true, status: 204, detail: 'collect.yml despachado' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.github.com/repos/dono/repo/actions/workflows/collect.yml/dispatches'
    );
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main' });
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['User-Agent']).toBeTruthy();
  });

  it('não chama a rede sem token', async () => {
    const fetchImpl = vi.fn();
    const result = await dispatchCollect(
      { GITHUB_REPOSITORY: 'dono/repo' },
      fetchImpl as unknown as typeof fetch
    );
    expect(result.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('devolve o status e o corpo quando o GitHub recusa', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('{"message":"Bad credentials"}', { status: 401 })
    );
    const result = await dispatchCollect(env, fetchImpl as unknown as typeof fetch);
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(result.detail).toContain('Bad credentials');
  });

  it('não lança quando a rede falha', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const result = await dispatchCollect(env, fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: false, status: null, detail: 'fetch failed' });
  });

  it.each([
    ['não responde', false],
    ['pinga o corpo sem terminar', true],
  ])('desiste no prazo quando o GitHub %s', { timeout: 2_000 }, async (_name, drips) => {
    const server = createServer((_req, res) => {
      if (!drips) return;
      res.writeHead(500);
      const timer = setInterval(() => res.write('.'), 20);
      res.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const abortAfter = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => abortAfter(100));
    try {
      const result = await dispatchCollect(env, (_url, init) => fetch(local, init));
      expect(result).toEqual({
        ok: false,
        status: null,
        detail: 'o GitHub não respondeu em 10 s',
      });
      expect(timeout).toHaveBeenCalledWith(DISPATCH_TIMEOUT_MS);
    } finally {
      timeout.mockRestore();
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('dispatchWorkflow', () => {
  it('manda os inputs junto com o ref', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const result = await dispatchWorkflow(
      env,
      'collection-stalled.yml',
      { minutes_since: '31' },
      fetchImpl as unknown as typeof fetch
    );

    expect(result).toEqual({ ok: true, status: 204, detail: 'collection-stalled.yml despachado' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.github.com/repos/dono/repo/actions/workflows/collection-stalled.yml/dispatches'
    );
    expect(JSON.parse(init.body as string)).toEqual({
      ref: 'main',
      inputs: { minutes_since: '31' },
    });
  });
});
