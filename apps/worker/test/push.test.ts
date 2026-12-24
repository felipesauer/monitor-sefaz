import { describe, expect, it, vi } from 'vitest';
import { PUSH_KEY_PREFIX, PUSH_VAPID_KEY } from '@monitor-sefaz/contracts';
import worker, { type Env } from '../src/index.js';
import {
  clientBucket,
  clientKey,
  PUSH_RENEW_AFTER_MS,
  PUSH_TTL_SECONDS,
  pushKeyFor,
  subscribe,
} from '../src/push.js';
import { PUSH_CLIENT_BUCKETS } from '../src/pushQuota.js';

const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
const subscription = {
  endpoint,
  keys: {
    p256dh:
      'BIVLv_zGt-SU_f9ICqb3tJN2JTgmq0WhAGX9s5_vwwGZ8E_XH57sNK5UhDXgqV77lQ7Pi3X1DFk17zRg8Vtp9Rk',
    auth: 'ypeBEsobvcr6wjGzmiPcTQ',
  },
};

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

  it('corpo sem tamanho declarado: para de ler ao passar do limite', async () => {
    const { env } = kvEnv();
    let read = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        read++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request('https://worker.example/push/subscribe', {
      method: 'POST',
      body,
      duplex: 'half',
    } as RequestInit);
    expect((await worker.fetch(request, env)).status).toBe(400);
    expect(read).toBeLessThan(10);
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

describe('chaves e prazo da assinatura', () => {
  const at = new Date('2026-12-23T12:00:00Z');
  const request = (ufs: string[]) =>
    new Request('https://worker.example/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription, ufs }),
    });

  it('recusa chave que não serve para cifrar, sem gravar', async () => {
    const { env, kv } = kvEnv();
    for (const keys of [
      { ...subscription.keys, p256dh: 'a' },
      { ...subscription.keys, auth: 'b' },
    ]) {
      const res = await post(
        '/push/subscribe',
        { subscription: { endpoint, keys }, ufs: ['MT'] },
        env
      );
      expect(res.status).toBe(400);
    }
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('grava com prazo e o renova quando o site reenvia depois de 30 dias', async () => {
    const { env, kv, store } = kvEnv();
    await subscribe(request(['MT']), env, at);
    expect(kv.put).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), {
      expirationTtl: PUSH_TTL_SECONDS,
    });

    const early = new Date(at.getTime() + PUSH_RENEW_AFTER_MS - 1);
    await subscribe(request(['MT']), env, early);
    expect(kv.put).toHaveBeenCalledTimes(1);

    const later = new Date(at.getTime() + PUSH_RENEW_AFTER_MS);
    const res = await subscribe(request(['MT']), env, later);
    expect(res).toMatchObject({ ok: true, status: 200, body: { changed: false } });
    expect(kv.put).toHaveBeenCalledTimes(2);
    expect(JSON.parse(store.get(await pushKeyFor(endpoint))!).updatedAt).toBe(later.toISOString());
  });
});

describe('orçamento diário', () => {
  const withQuota = (env: Env, granted: boolean) => {
    const take = vi.fn(async (_kind: string, _bucket: number) => granted);
    const PUSH_QUOTA = { getByName: () => ({ take }) } as unknown as Env['PUSH_QUOTA'];
    return { env: { ...env, PUSH_QUOTA }, take };
  };

  it('só reserva quando vai gravar, separando assinatura nova de mudança', async () => {
    const { env: base } = kvEnv();
    const { env, take } = withQuota(base, true);
    await post('/push/subscribe', { subscription, ufs: ['SP'] }, env);
    await post('/push/subscribe', { subscription, ufs: ['SP'] }, env);
    await post('/push/subscribe', { subscription, ufs: ['SP', 'MT'] }, env);
    await post('/push/subscribe', { subscription, ufs: ['XX'] }, env);
    await post('/push/unsubscribe', { endpoint }, env);
    expect(take.mock.calls.map(([kind]) => kind)).toEqual(['new', 'change', 'remove']);
  });

  it('esgotado: 429 sem gravar, e o que já estava gravado continua', async () => {
    const { env: base, kv, store } = kvEnv();
    await post('/push/subscribe', { subscription, ufs: ['SP'] }, base);
    const { env } = withQuota(base, false);
    const other = { ...subscription, endpoint: `${endpoint}-outro` };
    const res = await post('/push/subscribe', { subscription: other, ufs: ['SP'] }, env);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'limite de hoje atingido; tente amanhã' });
    expect(kv.put).toHaveBeenCalledTimes(1);

    // Era só a renovação do prazo: responde como se nada tivesse mudado.
    const later = new Date(Date.now() + PUSH_RENEW_AFTER_MS + 1000);
    const renewal = new Request('https://worker.example/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription, ufs: ['SP'] }),
    });
    expect(await subscribe(renewal, env, later)).toMatchObject({ ok: true, status: 200 });
    expect(store.size).toBe(1);
  });
});

describe('clientKey', () => {
  it('IPv4 vale inteiro; IPv6 vale pelo /64', () => {
    expect(clientKey('203.0.113.9')).toBe('203.0.113.9');
    expect(clientKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:0DB8:0001:0002::1')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(clientKey('2001:db8:1:3::1')).not.toBe(clientKey('2001:db8:1:2::1'));
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
    expect(clientKey(null)).toBe('sem-ip');
  });

  it('a faixa é estável e cabe no intervalo', async () => {
    const bucket = await clientBucket('203.0.113.9');
    expect(bucket).toBe(await clientBucket('203.0.113.9'));
    expect(Number.isInteger(bucket) && bucket >= 0 && bucket < PUSH_CLIENT_BUCKETS).toBe(true);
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
