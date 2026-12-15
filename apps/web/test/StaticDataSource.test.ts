import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompactHistoryDTO, HistoryFileDTO } from '@monitor-sefaz/contracts';
import { StaticDataSource } from '../src/api/StaticDataSource.js';

const BASE = 'https://site.example/';
const UPDATED_AT = '2026-09-08T12:00:00.000Z';
const UPDATED_MS = Date.parse(UPDATED_AT);
const HOUR = 60 * 60 * 1000;

const COMPACT: CompactHistoryDTO = {
  v: 1,
  updatedAt: UPDATED_AT,
  from: new Date(UPDATED_MS - 3 * HOUR).toISOString(),
  stepMs: 5 * 60 * 1000,
  segments: { 'NFe:SP': [[UPDATED_MS - 3 * HOUR, 'OPERATIONAL', 107]] },
  latency: { 'NFe:SP': [[UPDATED_MS - 3 * HOUR, 250]] },
};

const FULL: HistoryFileDTO = {
  updatedAt: UPDATED_AT,
  series: {
    'NFe:SP': [{ timestamp: UPDATED_AT, state: 'OPERATIONAL', cStat: 107, latencyMs: 99 }],
  },
};

function serve(files: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const name = url.slice(`${BASE}data/`.length).split('?')[0]!;
      return name in files
        ? new Response(JSON.stringify(files[name]), { status: 200 })
        : new Response('não achou', { status: 404 });
    })
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('StaticDataSource.getHistorySeries', () => {
  it('usa o arquivo compacto, sem baixar o history.json', async () => {
    const calls = serve({ 'history-compact.json': COMPACT, 'history.json': FULL });
    const series = await new StaticDataSource(BASE).getHistorySeries();
    expect(series['NFe:SP']).toHaveLength(4);
    expect(series['NFe:SP']![0]).toMatchObject({ state: 'OPERATIONAL', latencyMs: 250 });
    expect(calls.some((u) => u.includes('data/history.json'))).toBe(false);
  });

  it('cai no history.json quando o compacto ainda não existe', async () => {
    serve({ 'history.json': FULL });
    const series = await new StaticDataSource(BASE).getHistorySeries();
    expect(series).toEqual(FULL.series);
  });
});
