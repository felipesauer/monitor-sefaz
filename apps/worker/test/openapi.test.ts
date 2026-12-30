import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendObservations,
  COMPACT_HISTORY_STEP_MS,
  compactHistorySchema,
  emptyCompactHistory,
  encodeKvRound,
  historyResponseSchema,
  incidentArchiveSchema,
  KV_ROUND_KEY,
  newsFileSchema,
  nfseFileSchema,
  statusSnapshotSchema,
  summarySchema,
  uptimePeriodSchema,
} from '@monitor-sefaz/contracts';
import { renderOpenApi } from '../../web/src/lib/openapi.js';
import worker, { type Env } from '../src/index.js';

/**
 * As respostas do Worker contra o `openapi.json` que o site publica, nos dois
 * sentidos: toda resposta dada está no documento, e toda resposta do documento
 * acontece. O /mcp fica de fora: é JSON-RPC, coberto em mcp.test.ts.
 */

const AT = '2026-12-23T12:00:00.000Z';

interface DocResponse {
  description: string;
  content: Record<string, { schema: { $ref?: string } }>;
}
interface Doc {
  paths: Record<string, { get?: { responses: Record<string, DocResponse> } }>;
}
const doc = JSON.parse(renderOpenApi('https://worker.example', 'https://site.example/')) as Doc;

/** Cada schema citado no documento sai do contrato de mesmo nome (openapi.ts). */
const SCHEMAS: Record<string, (body: unknown) => unknown> = {
  StatusSnapshot: (body) => statusSnapshotSchema.parse(body),
  Summary: (body) => summarySchema.parse(body),
  CompactHistory: (body) => compactHistorySchema.parse(body),
  HistoryResponse: (body) => historyResponseSchema.parse(body),
  IncidentArchive: (body) => incidentArchiveSchema.parse(body),
  NewsFile: (body) => newsFileSchema.parse(body),
  NfseFile: (body) => nfseFileSchema.parse(body),
  UptimePeriod: (body) => uptimePeriodSchema.parse(body),
  Error: (body) => expect(body).toEqual({ error: expect.any(String) }),
};

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: AT,
  total: 1,
  operational: 1,
  failing: 0,
  availability: 100,
  avgLatencyMs: 250,
  byDocument: [],
  byAuthorizer: [],
});
const status = statusSnapshotSchema.parse({
  environment: 'production',
  generatedAt: AT,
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
      checkedAt: AT,
    },
  ],
});
const history = appendObservations(
  emptyCompactHistory(AT, COMPACT_HISTORY_STEP_MS),
  [{ id: 'NFe:SP', state: 'OPERATIONAL', cStat: 107, latencyMs: 250 }],
  Date.parse(AT)
);

const kv = (get: () => Promise<string | null>): Env => ({
  HISTORY: {
    get: async (key: string) => (key === KV_ROUND_KEY ? get() : null),
  } as unknown as KVNamespace,
});
const withRound = () => kv(async () => encodeKvRound(summary, status, JSON.stringify(history)));
const empty = () => kv(async () => null);
const unreadable = () => kv(async () => encodeKvRound(summary, status, '{cortado'));
const failing = () =>
  kv(async () => {
    throw new Error('KV GET failed: 429');
  });

/** O KV com a rodada e o site com os arquivos (`siteFiles.ts` guarda por endereço). */
const onSite = (host: string) => (): Env => ({ ...withRound(), SITE_URL: `https://${host}/` });
const site = onSite('site.example');
const siteDown = onSite('down.example');
const FILES: Record<string, unknown> = {
  'https://site.example/data/incidents.json': { v: 1, since: AT, updatedAt: AT, runs: [] },
  'https://site.example/data/uptime-daily.json': {
    v: 1,
    updatedAt: AT,
    days: { '2026-12-23': { 'NFe:SP': [287, 288] } },
  },
  'https://site.example/data/news.json': { updatedAt: AT, items: [] },
  'https://site.example/data/nfse.json': {
    v: 1,
    measuredAt: AT,
    start: AT,
    stepMinutes: 15,
    services: [],
  },
};

/** Rota do documento, endereço pedido, o KV e o status esperado. */
const CASES: [route: string, url: string, env: () => Env, status: number][] = [
  ['/status', '/status', withRound, 200],
  ['/status', '/status', empty, 503],
  ['/status', '/status', failing, 503],
  ['/status', '/status?uf=sp&document=nf-e', withRound, 200],
  ['/status', '/status?uf=sp,MG&document=nfe,cte', withRound, 200],
  ['/status', '/status?uf=XX', withRound, 400],
  ['/status', '/status?uf=SP', empty, 503],
  ['/incidents', '/incidents', site, 200],
  ['/incidents', '/incidents?uf=SP', site, 200],
  ['/incidents', '/incidents?uf=SP&days=7', site, 200],
  ['/incidents', '/incidents?document=rps', site, 400],
  ['/incidents', '/incidents', siteDown, 502],
  ['/uptime', '/uptime?month=2026-12', site, 200],
  ['/uptime', '/uptime?month=2026-12&uf=SP&document=NFe', site, 200],
  ['/uptime', '/uptime?month=12/2026', site, 400],
  ['/uptime', '/uptime?month=2026-12&days=7', site, 400],
  ['/uptime', '/uptime?month=2025-01', site, 404],
  ['/uptime', '/uptime', siteDown, 502],
  ['/news', '/news', site, 200],
  ['/news', '/news?document=NFe', site, 200],
  ['/news', '/news?uf=SP', site, 400],
  ['/news', '/news', siteDown, 502],
  ['/nfse', '/nfse', site, 200],
  ['/nfse', '/nfse?uf=SP', site, 400],
  ['/nfse', '/nfse', siteDown, 502],
  ['/summary', '/summary', withRound, 200],
  ['/summary', '/summary?uf=SP', withRound, 400],
  ['/summary', '/summary', empty, 503],
  ['/history', '/history', withRound, 200],
  ['/history', '/history?uf=SP', withRound, 400],
  ['/history', '/history', empty, 503],
  ['/services/{id}/history', '/services/NFe:SP/history', withRound, 200],
  ['/services/{id}/history', '/services/nfe%3Asp/history?period=72h', withRound, 200],
  ['/services/{id}/history', '/services/NFe:SP/history?period=7d', withRound, 400],
  ['/services/{id}/history', '/services/NFe:SP/history?period=', withRound, 400],
  ['/services/{id}/history', '/services/%E0%A4%A/history', withRound, 400],
  ['/services/{id}/history', '/services/NFe:ZZ/history', withRound, 404],
  ['/services/{id}/history', '/services/constructor/history', withRound, 404],
  ['/services/{id}/history', '/services/NFe:SP/history', unreadable, 502],
  ['/services/{id}/history', '/services/NFe:SP/history', empty, 503],
  ['/services/{id}/history', '/services/NFe:SP/history', failing, 503],
  ['/health', '/health', empty, 200],
  ['/badge/{uf}.svg', '/badge/SP.svg', withRound, 200],
  ['/badge/{uf}.svg', '/badge/SP.svg', empty, 200],
  ['/badge/{uf}.svg', '/badge/ZZ.svg', withRound, 404],
  ['/badge/nfse.svg', '/badge/nfse.svg', site, 200],
  ['/badge/nfse.svg', '/badge/nfse.svg', siteDown, 200],
  ['/badge/{documento}/{uf}.svg', '/badge/nfe/SP.svg', withRound, 200],
  ['/badge/{documento}/{uf}.svg', '/badge/rps/SP.svg', withRound, 404],
];

describe('respostas do Worker contra o openapi.json', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const file = FILES[String(url)];
      return file ? Response.json(file) : new Response('fora', { status: 503 });
    });
  });
  afterAll(() => void vi.restoreAllMocks());

  it.each(CASES)('%s: GET %s', async (route, url, env, expected) => {
    const res = await worker.fetch(new Request(`https://worker.example/api/v1${url}`), env());
    expect(res.status).toBe(expected);

    const documented = doc.paths[route]!.get!.responses[String(res.status)];
    expect(documented, `${route} não documenta ${res.status}`).toBeDefined();
    const type = res.headers.get('Content-Type')!.split(';')[0]!;
    expect(Object.keys(documented!.content)).toEqual([type]);
    const ref = documented!.content[type]!.schema.$ref?.split('/').at(-1);
    if (ref) SCHEMAS[ref]!(await res.json());
  });

  it('todas as respostas do documento têm um caso aqui', () => {
    const promised = Object.entries(doc.paths).flatMap(([route, { get }]) =>
      Object.keys(get?.responses ?? {}).map((code) => `${route} ${code}`)
    );
    const seen = new Set(CASES.map(([route, , , code]) => `${route} ${code}`));
    expect(promised.filter((response) => !seen.has(response))).toEqual([]);
  });

  it('a série responde com o id canônico e o período que valeu', async () => {
    const get = async (url: string) =>
      (await worker.fetch(new Request(`https://worker.example/api/v1${url}`), withRound())).json();
    expect(await get('/services/nfe:sp/history')).toMatchObject({ id: 'NFe:SP', period: '24h' });
    expect(await get('/services/nfe:sp/history?period=7d')).toEqual({
      error: 'period inválido: use 6h, 24h, 72h',
    });
  });
});
