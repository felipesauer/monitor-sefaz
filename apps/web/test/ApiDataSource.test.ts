import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompactHistoryDTO } from '@monitor-sefaz/contracts';
import { ApiDataSource, HISTORY_BLOB_TTL_MS } from '../src/api/ApiDataSource.js';

const BASE = 'https://worker.example';
const UPDATED_AT = '2026-09-08T12:00:00.000Z';
const UPDATED_MS = Date.parse(UPDATED_AT);
const HOUR = 60 * 60 * 1000;
const STEP = 5 * 60 * 1000;

/** 72h de NF-e/SP no ar, com uma queda que começa 30 minutos antes da última coleta. */
const HISTORY: CompactHistoryDTO = {
  v: 1,
  updatedAt: UPDATED_AT,
  from: new Date(UPDATED_MS - 72 * HOUR).toISOString(),
  stepMs: STEP,
  segments: {
    'NFe:SP': [
      [UPDATED_MS - 72 * HOUR, 'OPERATIONAL', 107],
      [UPDATED_MS - 30 * 60 * 1000, 'DOWN', 109],
    ],
  },
  latency: { 'NFe:SP': [[Math.floor(UPDATED_MS / HOUR) * HOUR, 420]] },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** `fetch` falso que responde por caminho e registra cada URL pedida. */
function fakeFetch(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const path = url.slice(BASE.length).split('?')[0]!;
    const route = routes[path];
    return route ? route() : json({ error: 'rota não encontrada' }, 404);
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ApiDataSource.getHistory', () => {
  it('expande a série do painel a partir do blob /history, sem a rota por serviço', async () => {
    const calls = fakeFetch({ '/api/v1/history': () => json(HISTORY) });
    const api = new ApiDataSource(BASE);

    const result = await api.getHistory('NFe:SP', '6h');

    expect(calls).toEqual([`${BASE}/api/v1/history`]);
    expect(result.id).toBe('NFe:SP');
    expect(result.period).toBe('6h');
    // 6h na cadência da coleta (5 min), com as duas pontas: 73 pontos.
    expect(result.points).toHaveLength(73);
    expect(result.points[0]!.timestamp).toBe(new Date(UPDATED_MS - 6 * HOUR).toISOString());
    expect(result.points.at(-1)).toEqual({
      timestamp: UPDATED_AT,
      state: 'DOWN',
      cStat: 109,
      latencyMs: 420,
    });
    expect(result.points.filter((p) => p.state === 'DOWN')).toHaveLength(7);
  });

  it('devolve série vazia para um serviço que o blob não tem', async () => {
    fakeFetch({ '/api/v1/history': () => json(HISTORY) });
    const result = await new ApiDataSource(BASE).getHistory('CTe:MT', '24h');
    expect(result.points).toEqual([]);
  });

  it('reaproveita o blob dentro do TTL e o busca de novo depois', async () => {
    const calls = fakeFetch({ '/api/v1/history': () => json(HISTORY) });
    let now = 1_000_000;
    const api = new ApiDataSource(BASE, () => now);

    await api.getHistorySeries();
    await api.getHistory('NFe:SP', '24h');
    await api.getHistory('NFe:SP', '72h');
    expect(calls).toHaveLength(1);

    now += HISTORY_BLOB_TTL_MS;
    await api.getHistory('NFe:SP', '24h');
    expect(calls).toHaveLength(2);
  });

  it('não guarda uma falha: a chamada seguinte tenta de novo', async () => {
    let fail = true;
    const calls = fakeFetch({
      '/api/v1/history': () => (fail ? json({ error: 'KV fora' }, 503) : json(HISTORY)),
    });
    const api = new ApiDataSource(BASE, () => 0);

    await expect(api.getHistory('NFe:SP', '6h')).rejects.toThrow('HTTP 503');
    fail = false;
    const result = await api.getHistory('NFe:SP', '6h');
    expect(result.points.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(2);
  });

  it('na API self-host (sem /history) usa a rota por serviço e não insiste no blob', async () => {
    const serie = {
      id: 'NFe:SP',
      period: '24h',
      points: [{ timestamp: UPDATED_AT, state: 'OPERATIONAL', cStat: 107, latencyMs: 300 }],
    };
    const calls = fakeFetch({ '/api/v1/services/NFe%3ASP/history': () => json(serie) });
    const api = new ApiDataSource(BASE);

    expect(await api.getHistory('NFe:SP', '24h')).toEqual(serie);
    expect(await api.getHistory('NFe:SP', '24h')).toEqual(serie);
    expect(calls).toEqual([
      `${BASE}/api/v1/history`,
      `${BASE}/api/v1/services/NFe%3ASP/history?period=24h`,
      `${BASE}/api/v1/services/NFe%3ASP/history?period=24h`,
    ]);
  });
});
