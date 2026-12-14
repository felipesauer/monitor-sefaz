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
import worker, { type Env } from '../src/index.js';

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

/** KV falso: só o `get(key, 'text')` que o Worker usa. */
function envWith(values: Record<string, string>): Env & { get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(async (key: string) => values[key] ?? null);
  return { HISTORY: { get } as unknown as KVNamespace, get };
}

const call = (path: string, env: Env) =>
  worker.fetch(new Request(`https://worker.example${path}`), env);

describe('Worker fetch', () => {
  it('serve /status, /summary e /history da rodada gravada numa chave só', async () => {
    const blob = '{"qualquer":"texto do KV"}';
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, blob) });

    const s = await call('/api/v1/status', env);
    expect(statusSnapshotSchema.parse(await s.json())).toEqual(status);
    const m = await call('/api/v1/summary', env);
    expect(summarySchema.parse(await m.json())).toEqual(summary);
    expect(await (await call('/api/v1/history', env)).text()).toBe(blob);
    expect(env.get).toHaveBeenCalledTimes(3);
    expect(env.get.mock.calls.every(([key]) => key === KV_ROUND_KEY)).toBe(true);
  });

  it('serve /status e /summary das chaves antigas enquanto a rodada nova não existe', async () => {
    const env = envWith({ [LATEST_SNAPSHOT_KEY]: encodeLatestSnapshot(summary, status) });

    const s = await call('/api/v1/status?env=production', env);
    expect(s.status).toBe(200);
    expect(statusSnapshotSchema.parse(await s.json())).toEqual(status);

    const m = await call('/api/v1/summary?env=production', env);
    expect(m.status).toBe(200);
    expect(summarySchema.parse(await m.json())).toEqual(summary);
    expect(m.headers.get('Access-Control-Allow-Origin')).toBe('*');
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
    const res = await call('/api/v1/history', envWith({ [COMPACT_HISTORY_KEY]: blob }));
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
    const env = envWith({ [COMPACT_HISTORY_KEY]: JSON.stringify(history) });

    const res = await call('/api/v1/services/NFe%3ASP/history?period=6h', env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; period: string; points: unknown[] };
    expect(body.id).toBe('NFe:SP');
    expect(body.period).toBe('6h');
    expect(body.points.length).toBeGreaterThan(0);
  });

  it('responde 404 em caminhos desconhecidos sem ler o KV', async () => {
    const env = envWith({ [LATEST_SNAPSHOT_KEY]: encodeLatestSnapshot(summary, status) });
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
