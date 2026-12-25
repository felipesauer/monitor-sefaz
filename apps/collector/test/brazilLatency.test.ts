import { describe, expect, it } from 'vitest';
import {
  applyGlobalping,
  BRAZIL_REMIND_EVERY_MS,
  BRAZIL_STALE_AFTER_MS,
  brazilLatencyFile,
  brazilProbeRecoveredEvent,
  brazilProbeStaleEvent,
  describeComparison,
  estimateFromConnect,
  MIN_RATIO_HOSTS,
  fetchBrazilProbe,
  lastBrazilMeasuredAt,
  probeUrlFrom,
} from '../src/brazilLatency.js';

const report = {
  measuredAt: '2026-12-15T17:00:00.000Z',
  colo: 'GRU',
  country: 'BR',
  hosts: {
    'b.gov.br:443': { firstByteMs: 60, outcome: 'ok' },
    'a.gov.br:443': { firstByteMs: null, outcome: 'error', detail: 'cert' },
    'c.gov.br:443': { firstByteMs: 80, outcome: 'ok' },
  },
};

describe('brazilLatency', () => {
  it('resume e compara por host', () => {
    const lines = describeComparison(report, new Map([['b.gov.br:443', 250]]));
    expect(lines[0]).toBe(
      'Latência no Brasil (datacenter GRU, BR): 2 de 3 hosts responderam; mediana até o 1º byte ' +
        '70 ms. Nos 1 hosts medidos pelos dois: Brasil 60 ms até o 1º byte × Actions 250 ms só de TLS'
    );
    expect(lines[1]).toBe('  a.gov.br:443: BR n/d (error: cert) · Actions n/d');
    expect(lines[2]).toBe('  b.gov.br:443: BR 60 (ok) · Actions 250');
  });

  it('deriva a URL do Worker de teste', () => {
    expect(probeUrlFrom('https://monitor-sefaz.x.workers.dev')).toBe(
      'https://monitor-sefaz-probe.x.workers.dev'
    );
    expect(probeUrlFrom('https://a.example', 'https://p.example')).toBe('https://p.example');
    expect(probeUrlFrom(undefined)).toBeNull();
  });

  it('devolve null quando o Worker falha', async () => {
    const failing = (async () => new Response('x', { status: 404 })) as typeof fetch;
    const result = await fetchBrazilProbe('https://w.example/', 1000, failing);
    expect(result.report).toBeNull();
    expect(result).toMatchObject({
      reason: 'https://w.example/probe/latency respondeu HTTP 404 x',
    });
  });
  it('tenta de novo quando só a conexão falha', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      if (calls < 3) {
        throw new TypeError('fetch failed', {
          cause: Object.assign(new Error('Connect Timeout Error'), {
            code: 'UND_ERR_CONNECT_TIMEOUT',
          }),
        });
      }
      return Response.json({ measuredAt: '2026-12-15T18:00:00Z', colo: 'GRU', hosts: {} });
    }) as typeof fetch;
    const result = await fetchBrazilProbe('https://w.example', 1000, flaky);
    expect(calls).toBe(3);
    expect(result.report).toMatchObject({ colo: 'GRU' });
  });

  it('uma resposta com outro formato é falha da sonda, e não derruba a coleta', async () => {
    for (const body of [{ status: 'ok' }, null, { measuredAt: 'x', hosts: {} }]) {
      const other = (async () => Response.json(body)) as typeof fetch;
      expect(await fetchBrazilProbe('https://w.example', 1000, other)).toEqual({
        report: null,
        reason: 'https://w.example/probe/latency: resposta fora do formato',
      });
    }
  });

  it('o prazo esgotado não é tentado de novo, e o motivo não fala em tentativas', async () => {
    let calls = 0;
    const slow = (async () => {
      calls += 1;
      throw new DOMException('o prazo acabou', 'TimeoutError');
    }) as typeof fetch;
    const result = await fetchBrazilProbe('https://w.example', 1000, slow);
    expect(calls).toBe(1);
    expect(result.report === null && result.reason).not.toContain('tentativas');
  });

  it('desiste depois das tentativas e diz quantas foram', async () => {
    let calls = 0;
    const down = (async () => {
      calls += 1;
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
      });
    }) as typeof fetch;
    const result = await fetchBrazilProbe('https://w.example', 1000, down, 2);
    expect(calls).toBe(2);
    expect(result).toMatchObject({ report: null });
    expect(result.report === null && result.reason).toContain('[2 tentativas]');
  });
});

describe('brazilLatencyFile', () => {
  it('publica por serviço o 1º byte do servidor dele, null sem resposta', () => {
    const file = brazilLatencyFile(
      {
        measuredAt: '2026-12-15T18:00:00Z',
        colo: 'GRU',
        country: 'BR',
        hosts: {
          'nfe.fazenda.sp.gov.br:443': { firstByteMs: 53.4, outcome: 'ok' },
          'nfe.fazenda.mg.gov.br:443': { firstByteMs: null, outcome: 'error', detail: 'x' },
        },
      },
      ['NFe:SP', 'NFe:MG', 'NFe:XX', 'NFe:ZZ'],
      (id) =>
        ({
          'NFe:SP': 'nfe.fazenda.sp.gov.br:443',
          'NFe:MG': 'nfe.fazenda.mg.gov.br:443',
          'NFe:XX': 'outro.gov.br:443',
        })[id] ?? null
    );
    expect(file).toEqual({
      v: 1,
      measuredAt: '2026-12-15T18:00:00Z',
      colo: 'GRU',
      services: { 'NFe:SP': 53, 'NFe:MG': null },
    });
  });

  it('traz a medida da coleta dos mesmos serviços quando recebe', () => {
    const file = brazilLatencyFile(
      {
        measuredAt: '2026-12-15T18:00:00Z',
        colo: 'GRU',
        country: 'BR',
        hosts: { 'bpe.sp:443': { firstByteMs: 26, outcome: 'ok' } },
      },
      ['BPe:SP', 'NFe:SP'],
      (id) => (id === 'BPe:SP' ? 'bpe.sp:443' : null),
      { 'NFe:SP': 150 }
    );
    expect(file.services).toEqual({ 'BPe:SP': 26 });
    expect(file.collector).toEqual({ 'BPe:SP': null });
  });
});

describe('brazilProbeRecoveredEvent', () => {
  const measured = '2026-12-15T17:00:00.000Z';
  const now = '2026-12-15T18:10:00.000Z';

  it('avisa a volta de uma parada que foi avisada, com o tempo dela', () => {
    expect(brazilProbeRecoveredEvent(measured, now, '2026-12-15T17:30:00.000Z')).toEqual({
      type: 'BRAZIL_PROBE_RECOVERED',
      occurredAt: now,
      payload: { lastMeasuredAt: measured, minutes: 70 },
    });
  });

  it('não avisa sem um aviso desta parada: nenhum, ou só o de uma parada antiga', () => {
    expect(brazilProbeRecoveredEvent(measured, now, null)).toBeNull();
    expect(brazilProbeRecoveredEvent(measured, now, '2026-12-01T10:00:00.000Z')).toBeNull();
    expect(brazilProbeRecoveredEvent(null, now, '2026-12-15T17:30:00.000Z')).toBeNull();
  });
});

describe('brazilProbeStaleEvent', () => {
  const measured = '2026-12-15T17:00:00.000Z';
  const after = (ms: number) => new Date(Date.parse(measured) + ms).toISOString();

  it('não avisa antes de meia hora nem sem medida anterior', () => {
    expect(brazilProbeStaleEvent(measured, after(BRAZIL_STALE_AFTER_MS - 1), null, 'x')).toBeNull();
    expect(brazilProbeStaleEvent(null, after(BRAZIL_STALE_AFTER_MS * 10), null, 'x')).toBeNull();
  });

  it('avisa uma vez por parada e lembra a cada 6 horas', () => {
    const first = brazilProbeStaleEvent(measured, after(BRAZIL_STALE_AFTER_MS), null, 'HTTP 500');
    expect(first).toMatchObject({
      type: 'BRAZIL_PROBE_STALE',
      payload: { lastMeasuredAt: measured, minutesSince: 30, reason: 'HTTP 500' },
    });
    const alertedAt = after(BRAZIL_STALE_AFTER_MS);
    expect(
      brazilProbeStaleEvent(measured, after(BRAZIL_STALE_AFTER_MS * 2), alertedAt, 'x')
    ).toBeNull();
    expect(
      brazilProbeStaleEvent(
        measured,
        after(BRAZIL_STALE_AFTER_MS + BRAZIL_REMIND_EVERY_MS),
        alertedAt,
        'x'
      )
    ).not.toBeNull();
  });

  it('um aviso de uma parada antiga não cala a parada nova', () => {
    const oldAlert = '2026-12-15T10:00:00.000Z';
    expect(
      brazilProbeStaleEvent(measured, after(BRAZIL_STALE_AFTER_MS), oldAlert, 'x')
    ).not.toBeNull();
  });
});

describe('lastBrazilMeasuredAt', () => {
  it('lê o measuredAt do arquivo e tolera arquivo ausente ou quebrado', () => {
    expect(lastBrazilMeasuredAt(JSON.stringify({ measuredAt: '2026-12-15T17:00:00Z' }))).toBe(
      '2026-12-15T17:00:00Z'
    );
    expect(lastBrazilMeasuredAt(null)).toBeNull();
    expect(lastBrazilMeasuredAt('{')).toBeNull();
    expect(lastBrazilMeasuredAt('{"measuredAt":"ontem"}')).toBeNull();
  });
});

describe('estimateFromConnect', () => {
  const ok = (firstByteMs: number, connectMs: number) => ({
    firstByteMs,
    connectMs,
    outcome: 'ok',
  });
  const hosts = {
    'a:443': ok(60, 30),
    'b:443': ok(80, 40),
    'c:443': ok(90, 30),
    'd:443': ok(100, 50),
    'e:443': ok(40, 20),
    'ms:443': { firstByteMs: null, connectMs: 25, outcome: 'timeout' },
    'fora:443': { firstByteMs: null, outcome: 'timeout', detail: 'sem conexão TCP' },
  };
  const base = { measuredAt: '2026-12-15T18:00:00Z', colo: 'GRU', country: 'BR', hosts };

  it('estima pela conexão TCP na razão mediana da rodada e marca o estimado', () => {
    const out = estimateFromConnect(base);
    // Razões 2, 2, 3, 2, 2: mediana 2.
    expect(out.hosts['ms:443']).toMatchObject({ firstByteMs: 50, outcome: 'ok', estimated: true });
    expect(out.hosts['fora:443']).toEqual(hosts['fora:443']);
    expect(out.hosts['a:443']).toEqual(hosts['a:443']);
  });

  it('com quantidade par de hosts, usa a média das duas razões do meio sem arredondar', () => {
    const even = {
      ...base,
      hosts: {
        'a:443': ok(20, 10),
        'b:443': ok(40, 20),
        'c:443': ok(60, 30),
        'd:443': ok(30, 10),
        'e:443': ok(60, 20),
        'f:443': ok(90, 30),
        'ms:443': { firstByteMs: null, connectMs: 10, outcome: 'timeout' },
      },
    };
    // Razões 2, 2, 2, 3, 3, 3: mediana 2,5 (o valor do meio de cima seria 3).
    const out = estimateFromConnect(even);
    expect(out.hosts['ms:443']).toMatchObject({
      firstByteMs: 25,
      outcome: 'ok',
      estimated: true,
      detail: 'estimada pela conexão TCP, 10 ms × 2.50',
    });
  });

  it(`sem ${MIN_RATIO_HOSTS} hosts com as duas medidas, não estima`, () => {
    const few = { ...base, hosts: { 'a:443': ok(60, 30), 'ms:443': hosts['ms:443'] } };
    expect(estimateFromConnect(few)).toBe(few);
  });

  it('o arquivo publicado lista os serviços estimados e o log conta à parte', () => {
    const out = estimateFromConnect(base);
    const file = brazilLatencyFile(out, ['NFe:MS', 'NFe:SP'], (id) =>
      id === 'NFe:MS' ? 'ms:443' : 'a:443'
    );
    expect(file.services).toEqual({ 'NFe:MS': 50, 'NFe:SP': 60 });
    expect(file.estimated).toEqual(['NFe:MS']);
    expect(describeComparison(out, new Map())[0]).toContain(
      '5 de 7 hosts responderam e 1 só aceitou a conexão'
    );
  });

  it('o arquivo publicado lista os serviços medidos pela Globalping', () => {
    const out = applyGlobalping(base, [
      { host: 'ms:443', connectMs: 30, firstByteMs: 70, outcome: 'ok', detail: 'Globalping, X' },
    ]);
    const file = brazilLatencyFile(out, ['NFe:MS', 'NFe:SP'], (id) =>
      id === 'NFe:MS' ? 'ms:443' : 'a:443'
    );
    expect(file.services).toEqual({ 'NFe:MS': 70, 'NFe:SP': 60 });
    expect(file.globalping).toEqual(['NFe:MS']);
    expect(file.estimated).toBeUndefined();
    expect(describeComparison(out, new Map())[0]).toContain(
      '5 de 7 hosts responderam, 1 medido por uma sonda Globalping'
    );
  });
});
