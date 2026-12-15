import { describe, it, expect, vi } from 'vitest';
import {
  appendObservations,
  COMPACT_HISTORY_KEY,
  COMPACT_HISTORY_STEP_MS,
  emptyCompactHistory,
  encodeKvRound,
  encodeLatestSnapshot,
  KV_ROUND_KEY,
  LATEST_SNAPSHOT_KEY,
  statusSnapshotSchema,
  summarySchema,
} from '@monitor-sefaz/contracts';
import worker, { readRound, ROUND_CACHE_SECONDS, type Env } from '../src/index.js';

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: '2026-12-12T12:00:00.000Z',
  total: 1,
  operational: 1,
  failing: 0,
  availability: 100,
  avgLatencyMs: 250,
  byDocument: [{ key: 'NFe', total: 1, operational: 1, availability: 100 }],
  byAuthorizer: [{ key: 'SP', total: 1, operational: 1, availability: 100 }],
});

const status = statusSnapshotSchema.parse({
  environment: 'production',
  generatedAt: '2026-12-12T12:00:00.000Z',
  services: [
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      environment: 'production',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
      latencyMs: 250,
      error: null,
      checkedAt: '2026-12-12T12:00:00.000Z',
    },
  ],
});

/** KV falso: só o `get(key, ...)` que o Worker usa. Cada chamada é um KV novo (cache vazio). */
function envWith(values: Record<string, string>): Env & { get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(async (key: string) => values[key] ?? null);
  return { HISTORY: { get } as unknown as KVNamespace, get };
}

const call = (path: string, env: Env) =>
  worker.fetch(new Request(`https://worker.example${path}`), env);

describe('Worker fetch', () => {
  it('serve /status, /summary e /history da rodada gravada numa chave só, com uma leitura', async () => {
    const blob = '{"qualquer":"texto do KV"}';
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, blob) });

    const s = await call('/api/v1/status', env);
    expect(statusSnapshotSchema.parse(await s.json())).toEqual(status);
    const m = await call('/api/v1/summary', env);
    expect(summarySchema.parse(await m.json())).toEqual(summary);
    expect(await (await call('/api/v1/history', env)).text()).toBe(blob);
    // As três rotas saem da mesma rodada, guardada na memória do isolate.
    expect(env.get).toHaveBeenCalledTimes(1);
    expect(env.get).toHaveBeenCalledWith(KV_ROUND_KEY, { type: 'text', cacheTtl: 60 });
    expect(m.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('não lê mais as chaves antigas: sem a rodada, responde 503', async () => {
    const env = envWith({
      [LATEST_SNAPSHOT_KEY]: encodeLatestSnapshot(summary, status),
      [COMPACT_HISTORY_KEY]: '{"v":1}',
    });
    expect((await call('/api/v1/status', env)).status).toBe(503);
    expect((await call('/api/v1/summary', env)).status).toBe(503);
    expect(env.get.mock.calls.every(([key]) => key === KV_ROUND_KEY)).toBe(true);
  });

  it('responde 503 em /status enquanto a coleta não gravou nenhuma rodada', async () => {
    const res = await call('/api/v1/status', envWith({}));
    expect(res.status).toBe(503);
  });

  it('responde 501 sem o binding do KV', async () => {
    const res = await call('/api/v1/summary', {});
    expect(res.status).toBe(501);
  });

  it('devolve o blob do histórico como está no KV, sem reescrever', async () => {
    const blob = '{"qualquer":"texto do KV"}';
    const res = await call(
      '/api/v1/history',
      envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, blob) })
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(blob);
  });

  it('expande a série de um serviço a partir do blob', async () => {
    const at = Date.parse('2026-12-12T12:00:00.000Z');
    const history = appendObservations(
      emptyCompactHistory(new Date(at).toISOString(), COMPACT_HISTORY_STEP_MS),
      [{ id: 'NFe:SP', state: 'OPERATIONAL', cStat: 107, latencyMs: 250 }],
      at
    );
    const env = envWith({
      [KV_ROUND_KEY]: encodeKvRound(summary, status, JSON.stringify(history)),
    });

    const res = await call('/api/v1/services/NFe%3ASP/history?period=6h', env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; period: string; points: unknown[] };
    expect(body.id).toBe('NFe:SP');
    expect(body.period).toBe('6h');
    expect(body.points.length).toBeGreaterThan(0);
  });

  it('responde 404 em caminhos desconhecidos sem ler o KV', async () => {
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, '{}') });
    for (const path of ['/', '/favicon.ico', '/wp-login.php']) {
      expect((await call(path, env)).status).toBe(404);
    }
    expect(env.get).not.toHaveBeenCalled();
  });

  it('mantém /health e o 410 de /collect', async () => {
    const env = envWith({});
    expect((await call('/health', env)).status).toBe(200);
    expect((await call('/api/v1/collect', env)).status).toBe(410);
  });
});

describe('readRound', () => {
  const round = encodeKvRound(summary, status, '{"v":1}');

  it('guarda a rodada por ROUND_CACHE_SECONDS e lê o KV de novo depois', async () => {
    const env = envWith({ [KV_ROUND_KEY]: round });
    const kv = env.HISTORY!;
    const t0 = Date.parse('2026-12-15T12:00:00Z');

    expect((await readRound(kv, t0))?.history).toBe('{"v":1}');
    await readRound(kv, t0 + ROUND_CACHE_SECONDS * 1000 - 1);
    expect(env.get).toHaveBeenCalledTimes(1);

    await readRound(kv, t0 + ROUND_CACHE_SECONDS * 1000);
    expect(env.get).toHaveBeenCalledTimes(2);
  });

  it('não guarda a ausência de rodada: a primeira gravação aparece na leitura seguinte', async () => {
    const values: Record<string, string> = {};
    const env = envWith(values);
    const kv = env.HISTORY!;

    expect(await readRound(kv, 0)).toBeNull();
    values[KV_ROUND_KEY] = round;
    expect((await readRound(kv, 1))?.summary).toBe(JSON.stringify(summary));
    expect(env.get).toHaveBeenCalledTimes(2);
  });
});
