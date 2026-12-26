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
import * as entry from '../src/index.js';
import worker, { type Env } from '../src/index.js';
import { readRound, ROUND_CACHE_SECONDS } from '../src/round.js';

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

  it('uma barra no final do endereço não muda a resposta', async () => {
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, '{}') });
    for (const path of ['/status', '/badge/SP.svg', '/services/NFe:XX/history']) {
      const plain = await call(`/api/v1${path}`, env);
      const slash = await call(`/api/v1${path}/`, env);
      expect(slash.status, path).toBe(plain.status);
      expect(await slash.text(), path).toBe(await plain.text());
    }
  });

  it('rota de leitura só aceita GET e HEAD; as outras seguem com o método delas', async () => {
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, '{}') });
    const ask = (method: string, path: string) =>
      worker.fetch(new Request(`https://worker.example${path}`, { method }), env);
    for (const path of ['/status', '/summary', '/history', '/health', '/badge/SP.svg', '/nfse']) {
      const res = await ask('POST', `/api/v1${path}`);
      expect(res.status, path).toBe(405);
      expect(await res.json()).toEqual({ error: 'use GET' });
    }
    expect((await ask('DELETE', '/api/v1/summary')).status).toBe(405);
    expect((await ask('HEAD', '/api/v1/status')).status).toBe(200);
    expect((await ask('OPTIONS', '/api/v1/status')).status).toBe(200);
    expect((await ask('POST', '/api/v1/nada')).status).toBe(404);
    expect((await ask('GET', '/api/v1/push/subscribe')).status).toBe(405);
  });

  it('mantém /health e o 410 de /collect', async () => {
    const env = envWith({});
    expect((await call('/health', env)).status).toBe(200);
    expect((await call('/api/v1/collect', env)).status).toBe(410);
  });
});

describe('Worker fetch com algo quebrado', () => {
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
  const failingKv = (): Env => ({
    HISTORY: {
      get: vi.fn(async () => {
        throw new Error('KV GET failed: 429 Too Many Requests');
      }),
    } as unknown as KVNamespace,
  });

  it('escape inválido no caminho: 400 no histórico e 404 no selo, em JSON', async () => {
    const env = envWith({ [KV_ROUND_KEY]: encodeKvRound(summary, status, '{}') });
    for (const [path, code] of [
      ['/api/v1/services/%E0%A4%A/history', 400],
      ['/api/v1/badge/%E0%A4%A.svg', 404],
      ['/api/v1/badge/%25x%/MT.svg', 404],
    ] as const) {
      const res = await call(path, env);
      expect(res.status, path).toBe(code);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(await res.json()).toHaveProperty('error');
    }
  });

  it('KV fora do ar: 503 em JSON com CORS, sem repetir o erro interno', async () => {
    const log = quiet();
    for (const path of ['/api/v1/status', '/api/v1/summary', '/api/v1/history', '/push/key']) {
      const res = await call(path, failingKv());
      expect(res.status, path).toBe(503);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(await res.json()).toEqual({
        error: 'falha ao atender o pedido; tente de novo em instantes',
      });
    }
    expect(log).toHaveBeenCalledWith(expect.stringContaining('429 Too Many Requests'));
    log.mockRestore();
  });

  it('selo com o KV fora do ar ou com a rodada corrompida: "sem dados", sem quebrar', async () => {
    const log = quiet();
    const down = await call('/api/v1/badge/MT.svg', failingKv());
    expect(down.status).toBe(200);
    expect(await down.text()).toContain('SEFAZ-MT: sem dados');
    expect(down.headers.get('Cache-Control')).toBe('public, max-age=60');

    const corrupt = envWith({ [KV_ROUND_KEY]: '{"a":1}\n{"services":[cortado\n{}' });
    const res = await call('/api/v1/badge/MT.svg', corrupt);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('SEFAZ-MT: sem dados');
    log.mockRestore();
  });
});

describe('exportações do arquivo de entrada', () => {
  it('são só o handler e classes: o runtime recusa constante, e o `wrangler dev` não sobe', () => {
    for (const [name, value] of Object.entries(entry)) {
      expect(typeof value, name).toBe(name === 'default' ? 'object' : 'function');
    }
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
