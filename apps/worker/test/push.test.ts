import { describe, expect, it, vi } from 'vitest';
import { PUSH_KEY_PREFIX, PUSH_VAPID_KEY } from '@monitor-sefaz/contracts';
import worker, { type Env } from '../src/index.js';
import { pushKeyFor } from '../src/push.js';

const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
const subscription = { endpoint, keys: { p256dh: 'BPk3', auth: 'q1w2' } };

function kvEnv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const kv = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => void store.set(key, value)),
    delete: vi.fn(async (key: string) => void store.delete(key)),
  };
  return { env: { HISTORY: kv as unknown as KVNamespace } as Env, kv, store };
}

const post = (path: string, body: unknown, env: Env, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`https://worker.example${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env
  );

describe('Worker /push', () => {
  it('grava a assinatura com as UFs, numa chave pelo hash do endpoint', async () => {
    const { env, store } = kvEnv();
    const res = await post('/push/subscribe', { subscription, ufs: ['SP', 'MT', 'SP'] }, env);
    expect(res.status).toBe(201);
    const key = await pushKeyFor(endpoint);
    expect(key.startsWith(PUSH_KEY_PREFIX)).toBe(true);
    expect(key).not.toContain('fcm');
    const record = JSON.parse(store.get(key)!);
    expect(record.ufs).toEqual(['MT', 'SP']);
    expect(record.subscription.endpoint).toBe(endpoint);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('não escreve de novo quando nada mudou', async () => {
    const { env, kv } = kvEnv();
    await post('/push/subscribe', { subscription, ufs: ['SP'] }, env);
    const res = await post('/push/subscribe', { subscription, ufs: ['SP'] }, env);
    expect(res.status).toBe(200);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });

  it('recusa endpoint fora dos serviços de push e UF inexistente', async () => {
    const { env, kv } = kvEnv();
    const bad = { ...subscription, endpoint: 'https://evil.example/push' };
    expect((await post('/push/subscribe', { subscription: bad, ufs: ['SP'] }, env)).status).toBe(
      400
    );
    expect((await post('/push/subscribe', { subscription, ufs: ['XX'] }, env)).status).toBe(400);
    expect((await post('/push/subscribe', '{nada', env)).status).toBe(400);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('aceita a NFS-e Nacional junto com as UFs, pela chave NFSE', async () => {
    const { env, store } = kvEnv();
    const res = await post('/push/subscribe', { subscription, ufs: ['SP', 'NFSE'] }, env);
    expect(res.status).toBe(201);
    expect(JSON.parse(store.get(await pushKeyFor(endpoint))!).ufs).toEqual(['NFSE', 'SP']);
  });

  it('aceita as Notas Técnicas novas, pela chave NT', async () => {
    const { env, store } = kvEnv();
    const res = await post('/push/subscribe', { subscription, ufs: ['NT', 'MT'] }, env);
    expect(res.status).toBe(201);
    expect(JSON.parse(store.get(await pushKeyFor(endpoint))!).ufs).toEqual(['MT', 'NT']);
  });

  it('recusa corpo grande demais', async () => {
    const { env } = kvEnv();
    const res = await post(
      '/push/subscribe',
      { subscription, ufs: ['SP'], x: 'a'.repeat(5000) },
      env
    );
    expect(res.status).toBe(400);
  });

  it('respeita o limite por IP', async () => {
    const { env, kv } = kvEnv();
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const res = await post(
      '/push/subscribe',
      { subscription, ufs: ['SP'] },
      { ...env, PUSH_LIMITER: limiter as unknown as RateLimit },
      { 'CF-Connecting-IP': '203.0.113.9' }
    );
    expect(res.status).toBe(429);
    expect(limiter.limit).toHaveBeenCalledWith({ key: '203.0.113.9' });
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('apaga a assinatura no unsubscribe', async () => {
    const { env, store } = kvEnv();
    await post('/push/subscribe', { subscription, ufs: ['SP'] }, env);
    const res = await post('/push/unsubscribe', { endpoint }, env);
    expect(res.status).toBe(200);
    expect(store.size).toBe(0);
  });

  it('só aceita POST', async () => {
    const { env } = kvEnv();
    const res = await worker.fetch(new Request('https://worker.example/push/subscribe'), env);
    expect(res.status).toBe(405);
  });
});

describe('Worker GET /push/key', () => {
  const get = (env: Env, method = 'GET') =>
    worker.fetch(new Request('https://worker.example/push/key', { method }), env);

  it('entrega só a chave pública, com cache', async () => {
    const { env } = kvEnv({
      [PUSH_VAPID_KEY]: JSON.stringify({
        v: 1,
        publicKey: 'BPub',
        privateKey: 'segredo',
        createdAt: '2026-12-15T18:00:00Z',
      }),
    });
    const res = await get(env);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ publicKey: 'BPub' });
    expect(text).not.toContain('segredo');
  });

  it('404 sem cache enquanto a coleta não gerou a chave', async () => {
    const { env } = kvEnv();
    const res = await get(env);
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('chave ilegível no KV: 500 em JSON, sem lançar', async () => {
    const { env } = kvEnv({ [PUSH_VAPID_KEY]: '{cortado' });
    const res = await get(env);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'chave inválida no KV' });
  });

  it('só aceita GET', async () => {
    const { env } = kvEnv();
    expect((await get(env, 'POST')).status).toBe(405);
  });
});
