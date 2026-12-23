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

  it('leva a queda que coube entre dois pontos, sem mudar a leitura do instante', async () => {
    const minute = 60_000;
    serve({
      'history-compact.json': {
        ...COMPACT,
        segments: {
          'NFe:SP': [
            [UPDATED_MS - 3 * HOUR, 'OPERATIONAL', 107],
            [UPDATED_MS - 100 * minute, 'DOWN', 108],
            [UPDATED_MS - 90 * minute, 'OPERATIONAL', 107],
          ],
        },
      },
    });
    const points = (await new StaticDataSource(BASE).getHistorySeries())['NFe:SP']!;
    expect(points.map((p) => p.state)).toEqual(Array(4).fill('OPERATIONAL'));
    expect(points.map((p) => p.worstState)).toEqual([
      'OPERATIONAL',
      'DOWN',
      'OPERATIONAL',
      'OPERATIONAL',
    ]);
  });

  it('cai no history.json quando o compacto ainda não existe', async () => {
    serve({ 'history.json': FULL });
    const series = await new StaticDataSource(BASE).getHistorySeries();
    expect(series).toEqual(FULL.series);
  });
});

describe('StaticDataSource: arquivo que falta e arquivo que falhou', () => {
  const OPTIONAL = [
    ['getIncidentArchive', 'incidents.json'],
    ['getUptimeDaily', 'uptime-daily.json'],
    ['getNews', 'news.json'],
    ['getClassTrib', 'cclasstrib.json'],
    ['getDetails', 'details.json'],
    ['getNfse', 'nfse.json'],
    ['getMaintenance', 'maintenance.json'],
    ['getMonthlyReports', 'monthly-reports.json'],
    ['getBrazilLatency', 'brazil-latency.json'],
    ['getTechnicalNotes', 'technical-notes.json'],
  ] as const;

  it('trata só o 404 como "ainda não existe"', async () => {
    serve({});
    const source = new StaticDataSource(BASE);
    expect(await source.getNfse()).toBeNull();
    const archive = await source.getIncidentArchive();
    expect(archive.runs).toEqual([]);
    expect(Date.parse(archive.since)).toBe(0);
    for (const [method] of OPTIONAL) await expect(source[method]()).resolves.toBeDefined();
  });

  it('lança com 503, em vez de devolver um arquivo vazio', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('fora', { status: 503 }))
    );
    const source = new StaticDataSource(BASE);
    for (const [method] of OPTIONAL) {
      await expect(source[method](), method).rejects.toThrow('HTTP 503');
    }
  });

  it('lança com o arquivo fora do formato', async () => {
    serve(Object.fromEntries(OPTIONAL.map(([, file]) => [file, { quebrado: true }])));
    const source = new StaticDataSource(BASE);
    for (const [method] of OPTIONAL) await expect(source[method](), method).rejects.toThrow();
  });

  it('um status.json fora do formato é erro, não um status vazio com a hora de agora', async () => {
    serve({ 'status.json': { services: 'nenhum' } });
    await expect(new StaticDataSource(BASE).getStatus()).rejects.toThrow('formato inesperado');
  });
});
