import { describe, it, expect, vi } from 'vitest';
import {
  COMPACT_HISTORY_KEY,
  CompactHistoryStore,
  decodeKvRound,
  KV_ROUND_KEY,
  type StatusSnapshotDTO,
  type SummaryDTO,
} from '@monitor-sefaz/contracts';
import {
  kvAlreadyWritten,
  kvConfigFromEnv,
  kvRestStore,
  putRound,
  toObservations,
} from '../src/kvHistory.js';

const config = { accountId: 'acc', namespaceId: 'ns', token: 'tok' };
const valueUrl =
  'https://api.cloudflare.com/client/v4/accounts/acc/storage/kv/namespaces/ns/values/history%3Av1';

/** KV falso atrás da API REST: guarda o último PUT e o devolve no GET. */
function fakeApi(initial: string | null = null) {
  let stored = initial;
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      stored = init.body as string;
      return new Response('{"success":true}', { status: 200 });
    }
    return stored === null
      ? new Response('{"success":false}', { status: 404 })
      : new Response(stored, { status: 200 });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls: fetchImpl.mock.calls };
}

const snapshot = (generatedAt: string, state: 'OPERATIONAL' | 'DOWN'): StatusSnapshotDTO => ({
  environment: 'production',
  generatedAt,
  services: [
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      environment: 'production',
      state,
      cStat: 107,
      xMotivo: null,
      latencyMs: 250,
      error: null,
      checkedAt: generatedAt,
    },
  ] as StatusSnapshotDTO['services'],
});

describe('kvRestStore', () => {
  it('desiste de uma API que não responde', async () => {
    const mute = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error));
      })) as unknown as typeof fetch;
    const store = kvRestStore({ accountId: 'a', namespaceId: 'n', token: 't' }, mute, 10);
    await expect(store.get('x')).rejects.toThrow(/timeout/i);
    await expect(store.put('x', 'y')).rejects.toThrow(/timeout/i);
  });

  it('lê e grava na chave do histórico, com o token e a chave codificada', async () => {
    const { fetchImpl, calls } = fakeApi();
    const store = kvRestStore(config, fetchImpl);

    expect(await store.get(COMPACT_HISTORY_KEY)).toBeNull();
    await store.put(COMPACT_HISTORY_KEY, '{"v":1}');
    expect(await store.get(COMPACT_HISTORY_KEY)).toBe('{"v":1}');

    const [url, init] = calls[1] as unknown as [string, RequestInit];
    expect(url).toBe(valueUrl);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('lança quando a API recusa, em vez de tratar como histórico vazio', async () => {
    const fetchImpl = (async () => new Response('', { status: 403 })) as unknown as typeof fetch;
    await expect(kvRestStore(config, fetchImpl).get(COMPACT_HISTORY_KEY)).rejects.toThrow(
      'HTTP 403'
    );
  });
});

describe('gravação de rodadas pelo Actions', () => {
  it('acumula as rodadas coletadas no mesmo formato que o Worker lê', async () => {
    const { fetchImpl } = fakeApi();
    const history = new CompactHistoryStore(kvRestStore(config, fetchImpl));
    const first = snapshot('2026-11-10T21:00:00.000Z', 'OPERATIONAL');
    const second = snapshot('2026-11-10T21:05:00.000Z', 'DOWN');

    await history.append(toObservations(first), Date.parse(first.generatedAt));
    const after = await history.append(toObservations(second), Date.parse(second.generatedAt));

    expect(after.segments['NFe:SP']!.map((s) => s[1])).toEqual(['OPERATIONAL', 'DOWN']);
    expect(after.updatedAt).toBe(second.generatedAt);
  });
});

describe('putRound', () => {
  const summary: SummaryDTO = {
    environment: 'production',
    generatedAt: '2026-12-12T12:00:00Z',
    total: 1,
    operational: 1,
    failing: 0,
    availability: 100,
    avgLatencyMs: 250,
    byDocument: [{ key: 'NFe', total: 1, operational: 1, availability: 100 }],
    byAuthorizer: [{ key: 'SP', total: 1, operational: 1, availability: 100 }],
  };

  /** KV falso com várias chaves, contando leituras e escritas. */
  function memoryKv(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    const reads: string[] = [];
    const writes: string[] = [];
    return {
      values,
      reads,
      writes,
      store: {
        async get(key: string) {
          reads.push(key);
          return values.get(key) ?? null;
        },
        async put(key: string, value: string) {
          writes.push(key);
          values.set(key, value);
        },
      },
    };
  }

  it('grava a rodada inteira com uma escrita só, numa chave que o Worker separa sem parse', async () => {
    const kv = memoryKv();
    const status = snapshot('2026-12-12T12:00:00Z', 'OPERATIONAL');

    await putRound(kv.store, summary, status);

    expect(kv.writes).toEqual([KV_ROUND_KEY]);
    const decoded = decodeKvRound(kv.values.get(KV_ROUND_KEY)!);
    expect(JSON.parse(decoded!.summary)).toEqual(summary);
    expect(JSON.parse(decoded!.status)).toEqual(status);
    expect(JSON.parse(decoded!.history).segments['NFe:SP']).toHaveLength(1);
  });

  it('acumula o histórico da rodada anterior com uma leitura por coleta', async () => {
    const kv = memoryKv();
    await putRound(kv.store, summary, snapshot('2026-12-12T12:00:00Z', 'OPERATIONAL'));
    kv.reads.length = 0;
    kv.writes.length = 0;

    const after = await putRound(kv.store, summary, snapshot('2026-12-12T12:05:00Z', 'DOWN'));

    expect(kv.reads).toEqual([KV_ROUND_KEY]);
    expect(kv.writes).toEqual([KV_ROUND_KEY]);
    expect(after.segments['NFe:SP']!.map((s) => s[1])).toEqual(['OPERATIONAL', 'DOWN']);
  });

  it('diz a hora da rodada que estava gravada, sem outra leitura', async () => {
    const kv = memoryKv();
    const seen: string[] = [];
    const put = (generatedAt: string) =>
      putRound(
        kv.store,
        { ...summary, generatedAt },
        snapshot(generatedAt, 'OPERATIONAL'),
        undefined,
        (at) => seen.push(at)
      );
    await put('2026-12-12T12:00:00Z');
    expect(seen).toEqual([]);
    await put('2026-12-12T13:00:00Z');
    expect(seen).toEqual(['2026-12-12T12:00:00Z']);
    expect(kv.reads).toHaveLength(2);
  });

  it('não lê mais a chave antiga: sem rodada gravada, o histórico começa vazio', async () => {
    const at = Date.parse('2026-12-12T12:00:00Z');
    const legacy = memoryKv();
    await new CompactHistoryStore(legacy.store).append(
      toObservations(snapshot('2026-12-12T12:00:00Z', 'OPERATIONAL')),
      at
    );
    expect(legacy.values.has(COMPACT_HISTORY_KEY)).toBe(true);
    legacy.reads.length = 0;

    const after = await putRound(legacy.store, summary, snapshot('2026-12-12T12:05:00Z', 'DOWN'));

    expect(legacy.reads).toEqual([KV_ROUND_KEY]);
    expect(after.segments['NFe:SP']!.map((s) => s[1])).toEqual(['DOWN']);
  });
});

describe('kvConfigFromEnv', () => {
  it('só devolve a configuração com as três variáveis', () => {
    expect(kvConfigFromEnv({})).toBeNull();
    expect(kvConfigFromEnv({ CLOUDFLARE_KV_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' })).toBeNull();
    expect(
      kvConfigFromEnv({
        CLOUDFLARE_KV_TOKEN: 't',
        CLOUDFLARE_ACCOUNT_ID: 'a',
        KV_NAMESPACE_ID: 'n',
      })
    ).toEqual({ token: 't', accountId: 'a', namespaceId: 'n' });
  });
});

describe('kvAlreadyWritten', () => {
  it('só pula a gravação quando a marca é da mesma rodada', () => {
    const at = '2026-12-15T20:00:00.000Z';
    expect(kvAlreadyWritten(null, at)).toBe(false);
    expect(kvAlreadyWritten(`${at}\n`, at)).toBe(true);
    expect(kvAlreadyWritten('2026-12-15T19:55:00.000Z', at)).toBe(false);
  });
});
