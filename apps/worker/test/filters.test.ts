import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeKvRound, KV_ROUND_KEY } from '@monitor-sefaz/contracts';
import type { StatusSnapshotDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import worker, { type Env } from '../src/index.js';

const AT = '2026-12-23T12:00:00.000Z';
const service = (id: string) => {
  const [document, uf] = id.split(':');
  return { id, document, uf, state: 'OPERATIONAL' };
};
const status = {
  environment: 'production',
  generatedAt: AT,
  services: ['NFe:MT', 'CTe:MT', 'NFe:SP', 'NFCe:SP'].map(service),
} as unknown as StatusSnapshotDTO;
const incidents = {
  v: 1,
  since: AT,
  updatedAt: AT,
  runs: ['NFe:MT', 'CTe:MT', 'NFe:SP'].map((id) => ({ id, state: 'DOWN', start: AT, end: null })),
  readSince: { 'BPe:MT': AT, 'BPe:SP': AT },
};
const news = {
  updatedAt: AT,
  items: [
    { id: 'a', documents: ['NFe', 'NFCe'] },
    { id: 'b', documents: ['CTe'] },
  ],
};

const nfse = { v: 1, measuredAt: AT, services: [{ id: 'sefin', status: 'online' }] };

const uptime = {
  v: 1,
  updatedAt: AT,
  days: {
    '2026-11-29': { 'NFe:MT': [100, 100] },
    '2026-11-30': { 'NFe:MT': [100, 200] },
    '2026-12-22': { 'NFe:MT': [288, 288], 'NFe:SP': [287, 288], 'CTe:MT': [0, 0] },
    '2026-12-23': { 'NFe:MT': [144, 144] },
  },
};

let host = 0;
const fetched = vi.fn();

/** Cada teste usa um site próprio: o Worker guarda os arquivos por endereço. */
function setup(archive: object = incidents) {
  const site = `https://site-${host++}.example/monitor`;
  const round = encodeKvRound({ generatedAt: AT } as SummaryDTO, status, '{}');
  const env = {
    SITE_URL: site,
    HISTORY: { get: async (key: string) => (key === KV_ROUND_KEY ? round : null) },
  } as unknown as Env;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    fetched(String(url));
    if (String(url) === `${site}/data/incidents.json`) return Response.json(archive);
    if (String(url) === `${site}/data/news.json`) return Response.json(news);
    if (String(url) === `${site}/data/nfse.json`) return Response.json(nfse);
    if (String(url) === `${site}/data/uptime-daily.json`) return Response.json(uptime);
    return new Response('não existe', { status: 404 });
  });
  const get = async (path: string) => {
    const res = await worker.fetch(new Request(`https://worker.example/api/v1${path}`), env);
    return { status: res.status, body: (await res.json()) as Record<string, never> };
  };
  return { site, get };
}

const ids = (list: { id: string }[]) => list.map((item) => item.id);

beforeEach(() => fetched.mockClear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('/status com filtro', () => {
  it.each([
    ['', ['NFe:MT', 'CTe:MT', 'NFe:SP', 'NFCe:SP']],
    ['?uf=MT', ['NFe:MT', 'CTe:MT']],
    ['?uf=sp&document=nfc-e', ['NFCe:SP']],
    ['?document=NFe', ['NFe:MT', 'NFe:SP']],
    ['?uf=MT&document=NFCe', []],
    ['?uf=MT,sp&document=nf-e', ['NFe:MT', 'NFe:SP']],
    ['?uf=SP&document=nfe,%20CTe,NFCe', ['NFe:SP', 'NFCe:SP']],
    ['?uf=SP&uf=MT&document=CTe', ['CTe:MT']],
    // O site chama com `env`, que aqui não filtra nada.
    ['?env=production', ['NFe:MT', 'CTe:MT', 'NFe:SP', 'NFCe:SP']],
  ])('%s', async (query, expected) => {
    const { body } = await setup().get(`/status${query}`);
    expect(ids(body.services!)).toEqual(expected);
    expect(body).toMatchObject({ environment: 'production', generatedAt: AT });
  });

  it.each([
    '?uf=XX',
    '?uf=',
    '?document=rps',
    '?uf=MT&document=',
    '?uf=MT,XX',
    '?uf=MT,',
    '?uf=MT&uf=',
    '?document=nfe,rps',
  ])('recusa %s em vez de devolver o Brasil inteiro', async (query) => {
    const { status: code, body } = await setup().get(`/status${query}`);
    expect(code).toBe(400);
    expect(body.error).toMatch(/inválid/);
  });
});

describe('filtro com outro nome, ou que a rota não tem', () => {
  it.each([
    ['/status?uf=MT&doc=nfe', 'o nome do filtro é document, e não doc'],
    ['/status?UF=MT', 'o nome do filtro é uf, e não UF'],
    ['/status?env=homologation', 'não tem o filtro env'],
    ['/summary?uf=MT', 'não tem o filtro uf'],
    ['/history?uf=MT', 'não tem o filtro uf'],
    ['/incidents?period=24h', 'não tem o filtro period'],
    ['/incidents?month=2026-12', 'não tem o filtro month'],
    ['/uptime?mes=2026-12', 'o nome do filtro é month'],
    ['/news?doc=nfe', 'o nome do filtro é document'],
    ['/nfse?estado=MT', 'não tem o filtro uf'],
    ['/services/NFe:SP/history?periodo=6h', 'o nome do filtro é period'],
  ])('%s responde 400', async (path, message) => {
    const { status: code, body } = await setup().get(path);
    expect(code).toBe(400);
    expect(body.error).toContain(message);
  });

  it('o que não é filtro continua aceito', async () => {
    const { get } = setup();
    for (const path of ['/status?t=123', '/summary?env=production&_=1', '/incidents?uf=MT&t=1'])
      expect((await get(path)).status, path).toBe(200);
  });
});

it('diz qual valor da lista não existe', async () => {
  const { get } = setup();
  expect((await get('/status?uf=SP,XX')).body.error).toContain('uf inválida: XX.');
  expect((await get('/incidents?document=nfe,rps')).body.error).toContain(
    'document inválido: rps.'
  );
});

describe('/incidents', () => {
  it('sem filtro, sai como o site publica; com filtro, só o que foi pedido', async () => {
    const { get } = setup();
    expect((await get('/incidents')).body).toEqual(incidents);
    const { body } = await get('/incidents?uf=mt&document=NFe');
    expect(ids(body.runs!)).toEqual(['NFe:MT']);
    expect(body.readSince).toEqual({});
    expect((await get('/incidents?uf=MT')).body.readSince).toEqual({ 'BPe:MT': AT });
    const both = (await get('/incidents?uf=MT,SP&document=NFe,BPe')).body;
    expect(ids(both.runs!)).toEqual(['NFe:MT', 'NFe:SP']);
    expect(both.readSince).toEqual({ 'BPe:MT': AT, 'BPe:SP': AT });
  });

  it('days deixa o que toca os últimos dias, junto com os outros filtros', async () => {
    vi.useFakeTimers({ now: Date.parse(AT) });
    const day = (n: number) => new Date(Date.parse(AT) - n * 86_400_000).toISOString();
    const run = (id: string, start: number, end: number | null) => ({
      id,
      start: day(start),
      end: end === null ? null : day(end),
    });
    const runs = [
      run('NFe:AC', 20, 10),
      run('NFe:MT', 20, 7),
      run('NFe:SP', 30, null),
      run('CTe:MT', 2, 1),
    ];
    const { get } = setup({ ...incidents, runs });
    expect(ids((await get('/incidents?days=7')).body.runs!)).toEqual([
      'NFe:MT',
      'NFe:SP',
      'CTe:MT',
    ]);
    expect(ids((await get('/incidents?days=3&uf=MT')).body.runs!)).toEqual(['CTe:MT']);
    const all = await get('/incidents?days=90');
    expect(all.body.runs!).toHaveLength(4);
    // O começo do registro segue dizendo até onde ele vai.
    expect(all.body.since).toBe(AT);
  });

  it.each(['0', '91', '-1', '1.5', '', '7d', '1&days=2'])('recusa days=%s', async (days) => {
    const { status: code, body } = await setup().get(`/incidents?days=${days}`);
    expect(code).toBe(400);
    expect(body.error).toContain('de 1 a 90');
  });

  it('pedidos seguidos usam o mesmo download', async () => {
    const { site, get } = setup();
    await Promise.all([get('/incidents'), get('/incidents?uf=MT')]);
    await get('/incidents?uf=SP');
    expect(fetched.mock.calls).toEqual([[`${site}/data/incidents.json`]]);
  });

  it('com o site fora, responde 502 e tenta de novo no pedido seguinte', async () => {
    const { get } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockResolvedValueOnce(new Response('fora', { status: 503 }));
    expect((await get('/incidents')).status).toBe(502);
    expect((await get('/incidents')).status).toBe(200);
  });
});

describe('/uptime', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.parse(AT) }));

  it('sem mês nem dias, traz o mês em andamento até hoje', async () => {
    const { status: code, body } = await setup().get('/uptime');
    expect(code).toBe(200);
    expect(body).toEqual({
      from: '2026-12-01',
      to: '2026-12-23',
      complete: false,
      since: '2026-11-29',
      updatedAt: AT,
      services: [
        { id: 'NFe:MT', document: 'NFe', uf: 'MT', up: 432, total: 432, percent: 100, days: 2 },
        { id: 'NFe:SP', document: 'NFe', uf: 'SP', up: 287, total: 288, percent: 99.65, days: 1 },
      ],
    });
  });

  it('o mês fechado vai até o último dia, e os filtros valem', async () => {
    const { get } = setup();
    const { body } = await get('/uptime?month=2026-11&uf=mt&document=nf-e');
    expect(body).toMatchObject({ from: '2026-11-01', to: '2026-11-30', complete: false });
    expect(body.services).toMatchObject([{ id: 'NFe:MT', up: 200, total: 300, percent: 66.66 }]);
    // Serviço sem leitura no período: lista vazia, e não 0%.
    expect((await get('/uptime?uf=MT&document=CTe')).body.services).toEqual([]);
  });

  it('days conta hoje, e diz quando o período foi medido por inteiro', async () => {
    const { get } = setup();
    const two = (await get('/uptime?days=2&uf=MT')).body;
    expect(two).toMatchObject({ from: '2026-12-22', to: '2026-12-23', complete: true });
    expect(two.services).toMatchObject([{ id: 'NFe:MT', total: 432 }]);
    expect((await get('/uptime?days=3')).body.complete).toBe(false);
  });

  it('mês sem medida responde 404 e diz o que há guardado', async () => {
    const { get } = setup();
    for (const month of ['2026-10', '2027-01']) {
      const { status: code, body } = await get(`/uptime?month=${month}`);
      expect(code).toBe(404);
      expect(body.error).toContain('de 2026-11-29 a 2026-12-23');
    }
  });

  it.each([
    ['month=2026-13', 'AAAA-MM'],
    ['month=', 'AAAA-MM'],
    ['month=2026-11&month=2026-12', 'um mês só'],
    ['days=201', 'de 1 a 200'],
    ['month=2026-12&days=7', 'não os dois'],
    ['uf=XX', 'uf inválida'],
  ])('recusa %s', async (query, message) => {
    const { status: code, body } = await setup().get(`/uptime?${query}`);
    expect(code).toBe(400);
    expect(body.error).toContain(message);
  });
});

describe('/news', () => {
  it('filtra por documento, e recusa o filtro por estado', async () => {
    const { get } = setup();
    expect((await get('/news')).body).toEqual(news);
    expect(ids((await get('/news?document=nfce')).body.items!)).toEqual(['a']);
    expect(ids((await get('/news?document=nfce,cte')).body.items!)).toEqual(['a', 'b']);
    const uf = await get('/news?uf=MT');
    expect(uf).toMatchObject({ status: 400, body: { error: expect.stringMatching(/nacionais/) } });
  });
});

describe('/nfse', () => {
  it('traz o arquivo publicado, e recusa os filtros, que ela não tem', async () => {
    const { get } = setup();
    expect((await get('/nfse')).body).toEqual(nfse);
    for (const query of ['uf=SP', 'document=nfe'])
      expect(await get(`/nfse?${query}`)).toMatchObject({
        status: 400,
        body: { error: expect.stringMatching(/uma só para o país/) },
      });
  });
});
