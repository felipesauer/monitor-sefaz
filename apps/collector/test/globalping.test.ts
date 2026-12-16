import { describe, expect, it } from 'vitest';
import {
  applyGlobalping,
  estimateFromConnect,
  hostsWithoutFirstByte,
} from '../src/brazilLatency.js';
import {
  GLOBALPING_API,
  GLOBALPING_MAX_HOSTS,
  hostName,
  measureFromBrazil,
  measureFromJson,
  parseGlobalpingMemory,
  pickGlobalpingHosts,
  recentGlobalping,
  rememberGlobalping,
  type GlobalpingMeasure,
} from '../src/globalping.js';

const finished = (tcp: number | null, tls: number | null) => ({
  status: 'finished',
  results: [
    {
      probe: { city: 'São Paulo', country: 'BR', network: 'Rede X' },
      result: { status: 'finished', timings: { tcp, tls, firstByte: 90 } },
    },
  ],
});

interface Call {
  url: string;
  init?: RequestInit;
}

function fakeApi(handlers: {
  create?: (body: { target: string }, n: number) => Response;
  get?: (id: string, n: number) => Response;
}) {
  const calls: Call[] = [];
  let creates = 0;
  let gets = 0;
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === `${GLOBALPING_API}/measurements`) {
      creates += 1;
      const body = JSON.parse(String(init?.body)) as { target: string };
      return handlers.create
        ? handlers.create(body, creates)
        : Response.json({ id: `id-${body.target}` }, { status: 202 });
    }
    gets += 1;
    const id = decodeURIComponent(url.slice(`${GLOBALPING_API}/measurements/`.length));
    return handlers.get ? handlers.get(id, gets) : Response.json(finished(20, 25));
  }) as typeof fetch;
  return { impl, calls };
}

const noSleep = async () => {};

describe('globalping', () => {
  it('tira a porta do host', () => {
    expect(hostName('www.sefaz.mt.gov.br:443')).toBe('www.sefaz.mt.gov.br');
  });

  it('soma conexão e TLS e diz de onde mediu', () => {
    expect(measureFromJson('a.gov.br:443', finished(20, 25))).toEqual({
      host: 'a.gov.br:443',
      connectMs: 20,
      firstByteMs: 45,
      outcome: 'ok',
      detail: 'Globalping, São Paulo (Rede X)',
    });
  });

  it('marca como falha quando a sonda não completou o TLS', () => {
    const json = {
      status: 'finished',
      results: [
        {
          probe: { city: 'Curitiba', network: 'Y' },
          result: { status: 'failed', timings: { tcp: 30, tls: null }, rawOutput: 'ECONNRESET' },
        },
      ],
    };
    expect(measureFromJson('a.gov.br:443', json)).toMatchObject({
      connectMs: 30,
      firstByteMs: null,
      outcome: 'failed',
      detail: 'Globalping, Curitiba (Y): ECONNRESET',
    });
    expect(measureFromJson('a.gov.br:443', { status: 'finished', results: [] })).toMatchObject({
      outcome: 'failed',
      detail: 'Globalping, sonda no Brasil: sem sonda no Brasil',
    });
  });

  it('pede uma sonda no Brasil por servidor, em HTTPS, e espera o resultado', async () => {
    const { impl, calls } = fakeApi({
      get: (id, n) =>
        n <= 2
          ? Response.json({ status: 'in-progress', results: [] })
          : Response.json(finished(10, 12)),
    });
    const result = await measureFromBrazil(['a.gov.br:443', 'b.gov.br:8443'], {
      fetchImpl: impl,
      sleep: noSleep,
      token: 'tk',
    });
    expect(result.reason).toBeUndefined();
    expect(result.measures.map((m) => [m.host, m.firstByteMs])).toEqual([
      ['a.gov.br:443', 22],
      ['b.gov.br:8443', 22],
    ]);
    const post = calls[1]!;
    expect(JSON.parse(String(post.init?.body))).toEqual({
      type: 'http',
      target: 'b.gov.br',
      inProgressUpdates: false,
      locations: [{ country: 'BR', limit: 1 }],
      measurementOptions: { protocol: 'HTTPS', port: 8443, request: { method: 'HEAD', path: '/' } },
    });
    expect((post.init?.headers as Record<string, string>).authorization).toBe('Bearer tk');
  });

  it('para de pedir no limite de testes e devolve o motivo', async () => {
    const { impl, calls } = fakeApi({
      create: (body, n) =>
        n === 1
          ? Response.json({ id: 'id-a' }, { status: 202 })
          : new Response('{"error":"too many requests"}', { status: 429 }),
    });
    const result = await measureFromBrazil(['a.gov.br:443', 'b.gov.br:443', 'c.gov.br:443'], {
      fetchImpl: impl,
      sleep: noSleep,
    });
    expect(result.measures.map((m) => m.host)).toEqual(['a.gov.br:443']);
    expect(result.reason).toContain('HTTP 429');
    expect(calls.filter((c) => c.url.endsWith('/measurements'))).toHaveLength(2);
  });

  it('desiste no prazo e conta as medições sem resultado', async () => {
    let t = 0;
    const { impl } = fakeApi({ get: () => Response.json({ status: 'in-progress', results: [] }) });
    const result = await measureFromBrazil(['a.gov.br:443'], {
      fetchImpl: impl,
      sleep: async (ms) => {
        t += ms;
      },
      now: () => t,
      timeoutMs: 5000,
    });
    expect(result.measures).toEqual([]);
    expect(result.reason).toBe('1 medição(ões) sem resultado no prazo');
  });

  it('não passa do teto de servidores por rodada', async () => {
    const { impl, calls } = fakeApi({});
    const hosts = Array.from({ length: GLOBALPING_MAX_HOSTS + 5 }, (_, i) => `h${i}.gov.br:443`);
    await measureFromBrazil(hosts, { fetchImpl: impl, sleep: noSleep });
    expect(calls.filter((c) => c.url.endsWith('/measurements'))).toHaveLength(GLOBALPING_MAX_HOSTS);
  });

  it('a API fora do ar não derruba a coleta', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    const result = await measureFromBrazil(['a.gov.br:443'], {
      fetchImpl: failing,
      sleep: noSleep,
    });
    expect(result).toEqual({ measures: [], reason: 'criar a medição: fetch failed' });
  });
});

describe('applyGlobalping', () => {
  const report = {
    measuredAt: '2026-12-16T10:00:00.000Z',
    colo: 'GRU',
    country: 'BR',
    hosts: {
      'ok1.gov.br:443': { firstByteMs: 40, connectMs: 20, outcome: 'ok' },
      'ok2.gov.br:443': { firstByteMs: 44, connectMs: 22, outcome: 'ok' },
      'ok3.gov.br:443': { firstByteMs: 60, connectMs: 30, outcome: 'ok' },
      'ok4.gov.br:443': { firstByteMs: 50, connectMs: 25, outcome: 'ok' },
      'ok5.gov.br:443': { firstByteMs: 36, connectMs: 18, outcome: 'ok' },
      'ms.gov.br:443': { firstByteMs: null, connectMs: 30, outcome: 'timeout' },
      'mt.gov.br:443': { firstByteMs: null, connectMs: 10, outcome: 'timeout' },
    },
  };

  it('lista só os hosts sem o 1º byte', () => {
    expect(hostsWithoutFirstByte(report)).toEqual(['ms.gov.br:443', 'mt.gov.br:443']);
  });

  it('usa a sonda onde ela mediu e deixa a estimativa para o resto', () => {
    const merged = applyGlobalping(report, [
      {
        host: 'ms.gov.br:443',
        connectMs: 35,
        firstByteMs: 80,
        outcome: 'ok',
        detail: 'Globalping, Campo Grande (Z)',
      },
      { host: 'mt.gov.br:443', connectMs: null, firstByteMs: null, outcome: 'failed', detail: 'x' },
      // Host que o Worker mediu: a sonda não sobrescreve.
      { host: 'ok1.gov.br:443', connectMs: 1, firstByteMs: 2, outcome: 'ok', detail: 'y' },
    ]);
    expect(merged.hosts['ms.gov.br:443']).toEqual({
      firstByteMs: 80,
      connectMs: 35,
      outcome: 'ok',
      detail: 'Globalping, Campo Grande (Z)',
      via: 'globalping',
    });
    expect(merged.hosts['ok1.gov.br:443']).toBe(report.hosts['ok1.gov.br:443']);
    const final = estimateFromConnect(merged);
    // A razão vem só dos hosts do Worker (2,0), não da sonda (80/35).
    expect(final.hosts['mt.gov.br:443']).toMatchObject({ firstByteMs: 20, estimated: true });
    expect(final.hosts['ms.gov.br:443']?.estimated).toBeUndefined();
  });
});

describe('rodízio da Globalping', () => {
  const ok = (host: string, firstByteMs: number): GlobalpingMeasure => ({
    host,
    connectMs: 10,
    firstByteMs,
    outcome: 'ok',
    detail: 'Globalping, Sao Paulo (Oracle)',
  });
  const hosts = Array.from({ length: 25 }, (_, i) => `h${String(i).padStart(2, '0')}.gov.br:443`);

  it('mede primeiro quem nunca foi medido, depois quem foi medido há mais tempo', () => {
    let memory = parseGlobalpingMemory(null);
    const first = pickGlobalpingHosts(hosts, memory);
    expect(first).toEqual(hosts.slice(0, GLOBALPING_MAX_HOSTS));
    memory = rememberGlobalping(
      memory,
      first.map((h) => ok(h, 50)),
      '2026-12-16T10:00:00Z'
    );
    const second = pickGlobalpingHosts(hosts, memory);
    expect(second).toEqual(hosts.slice(12, 24));
    memory = rememberGlobalping(
      memory,
      second.map((h) => ok(h, 50)),
      '2026-12-16T10:05:00Z'
    );
    // O que sobrou (h24) e depois os da primeira rodada.
    expect(pickGlobalpingHosts(hosts, memory)).toEqual([hosts[24], ...hosts.slice(0, 11)]);
  });

  it('reaproveita a medida por meia hora e diz de quando ela é', () => {
    const memory = rememberGlobalping(
      parseGlobalpingMemory(null),
      [ok('a.gov.br:443', 80)],
      '2026-12-16T10:00:00Z'
    );
    const at = (iso: string) => recentGlobalping(memory, ['a.gov.br:443'], Date.parse(iso));
    expect(at('2026-12-16T10:00:00Z')[0]?.detail).toBe('Globalping, Sao Paulo (Oracle)');
    expect(at('2026-12-16T10:10:00Z')[0]).toMatchObject({
      firstByteMs: 80,
      detail: 'Globalping, Sao Paulo (Oracle), há 10 min',
    });
    expect(at('2026-12-16T10:31:00Z')).toEqual([]);
  });

  it('não reaproveita falha e esquece quem não é medido há um dia', () => {
    let memory = rememberGlobalping(
      parseGlobalpingMemory(null),
      [
        { ...ok('falha.gov.br:443', 0), firstByteMs: null, outcome: 'failed' },
        ok('velho.gov.br:443', 9),
      ],
      '2026-12-15T09:00:00Z'
    );
    expect(
      recentGlobalping(memory, ['falha.gov.br:443'], Date.parse('2026-12-15T09:01:00Z'))
    ).toEqual([]);
    memory = rememberGlobalping(memory, [ok('novo.gov.br:443', 9)], '2026-12-16T10:00:00Z');
    expect(Object.keys(memory.hosts)).toEqual(['novo.gov.br:443']);
  });

  it('lê o arquivo sem confiar nele', () => {
    expect(parseGlobalpingMemory({ v: 2, hosts: {} }).hosts).toEqual({});
    const memory = parseGlobalpingMemory({
      v: 1,
      hosts: {
        'a.gov.br:443': { at: 'ontem', outcome: 'ok', detail: 'x' },
        'b.gov.br:443': {
          at: '2026-12-16T10:00:00Z',
          outcome: 'ok',
          detail: 'x',
          firstByteMs: 'rápido',
          connectMs: 12.4,
        },
      },
    });
    expect(memory.hosts).toEqual({
      'b.gov.br:443': {
        at: '2026-12-16T10:00:00Z',
        outcome: 'ok',
        detail: 'x',
        firstByteMs: null,
        connectMs: 12,
      },
    });
  });
});
