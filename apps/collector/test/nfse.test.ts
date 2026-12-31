import { createServer, type AddressInfo, type Server } from 'node:net';
import { nfseFileSchema } from '@monitor-sefaz/contracts';
import { describe, expect, it, vi } from 'vitest';
import { GLOBALPING_API, type GlobalpingResult } from '../src/globalping.js';
import { emptyNfseDaily, recordNfseDaily, seedNfseDaily } from '../src/nfseDaily.js';
import {
  checkNfse,
  classifyNfse,
  confirmNfse,
  isCertificateAlert,
  NFSE_MTLS_DETAIL,
  describeNfse,
  NFSE_APIS,
  NFSE_SLOW_MS,
  NFSE_UNREAD_DETAIL,
  nfseEvents,
  nfseFile,
  nfseIncidents,
  nfseStates,
  parseNfseWindow,
  probeNfseUrl,
  recordNfse,
  type NfseProbeResult,
  type NfseReach,
  type NfseSample,
  type NfseWindowFile,
} from '@monitor-sefaz/core';
import { nfseReachFromEnv } from '../src/nfseReach.js';

const ok = (id: string, ms = 300): NfseSample => ({
  id,
  status: 'online',
  httpStatus: 200,
  handshakeMs: 120,
  responseMs: ms,
});
const down = (id: string): NfseSample => ({
  id,
  status: 'offline',
  httpStatus: null,
  handshakeMs: null,
  responseMs: null,
  detail: 'ECONNREFUSED',
});

describe('classifyNfse', () => {
  it('resposta abaixo de 500 está no ar, mesmo 401 ou 404', () => {
    for (const code of [200, 302, 401, 404]) {
      expect(
        classifyNfse('sefin', { httpStatus: code, handshakeMs: 80, responseMs: 200 }).status
      ).toBe('online');
    }
  });

  it('lenta acima do limite, fora no 5xx ou sem resposta', () => {
    expect(
      classifyNfse('a', { httpStatus: 200, handshakeMs: 80, responseMs: NFSE_SLOW_MS + 1 })
    ).toMatchObject({ status: 'slow', detail: `resposta em ${NFSE_SLOW_MS + 1} ms` });
    expect(classifyNfse('a', { httpStatus: 503, handshakeMs: 80, responseMs: 100 })).toMatchObject({
      status: 'offline',
      detail: 'o servidor respondeu HTTP 503',
    });
    expect(
      classifyNfse('a', {
        httpStatus: null,
        handshakeMs: null,
        responseMs: null,
        error: 'ETIMEDOUT',
      })
    ).toMatchObject({ status: 'offline', detail: 'ETIMEDOUT' });
  });
});

describe('checkNfse', () => {
  it('mede todas as APIs e não deixa um erro derrubar a rodada', async () => {
    const samples = await checkNfse(NFSE_APIS, async (url) => {
      if (url.includes('adn.nfse')) throw new Error('boom');
      return { httpStatus: 200, handshakeMs: 90, responseMs: 250 };
    });
    expect(samples.map((s) => [s.id, s.status])).toEqual([
      ['sefin', 'online'],
      ['adn', 'offline'],
      ['sefin-restrita', 'online'],
      ['adn-restrita', 'online'],
    ]);
    expect(samples[1]?.detail).toBe('boom');
    expect(describeNfse(samples.slice(0, 2))).toBe(
      'NFS-e Nacional: sefin online HTTP 200 250 ms · adn offline (boom)'
    );
  });

  it('só aponta para endereços oficiais do nfse.gov.br', () => {
    for (const api of NFSE_APIS) expect(new URL(api.url).hostname).toMatch(/\.nfse\.gov\.br$/);
  });
});

describe('API que pede certificado digital', () => {
  it('reconhece o alerta de certificado vindo do servidor', () => {
    const err = (code: string) => Object.assign(new Error('x'), { code });
    expect(isCertificateAlert(err('ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE'))).toBe(true);
    expect(isCertificateAlert(err('ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE'))).toBe(true);
    expect(isCertificateAlert(err('ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED'))).toBe(true);
    expect(isCertificateAlert(err('ECONNREFUSED'))).toBe(false);
    expect(isCertificateAlert(new Error('sem código'))).toBe(false);
  });

  it('conta o alerta como no ar, e lento acima do limite', () => {
    const alert = { httpStatus: null, handshakeMs: null, responseMs: 120, tlsAlert: true };
    expect(classifyNfse('adn', alert)).toMatchObject({
      status: 'online',
      detail: NFSE_MTLS_DETAIL,
    });
    expect(classifyNfse('adn', { ...alert, responseMs: NFSE_SLOW_MS + 1 }).status).toBe('slow');
    expect(classifyNfse('adn', { ...alert, tlsAlert: false }).status).toBe('offline');
  });
});

describe('janela e arquivo', () => {
  const apis = NFSE_APIS.slice(0, 2);

  it('ignora janela fora do formato e descarta o que passou de 7 dias', () => {
    expect(parseNfseWindow({ v: 1, rounds: [] })).toEqual({ v: 2, rounds: [] });
    let w = parseNfseWindow(null);
    w = recordNfse(w, '2026-12-01T00:00:00.000Z', [ok('sefin')]);
    w = recordNfse(w, '2026-12-09T00:00:00.000Z', [ok('sefin')]);
    expect(w.rounds.map((r) => r.at)).toEqual(['2026-12-09T00:00:00.000Z']);
    // A mesma rodada não entra duas vezes.
    w = recordNfse(w, '2026-12-09T00:00:00.000Z', [down('sefin')]);
    expect(w.rounds).toHaveLength(1);
    expect(w.rounds[0]?.s.sefin).toBe('x');
  });

  it('resume 24 h, uptime e desde quando', () => {
    let w = parseNfseWindow(null);
    const t0 = Date.parse('2026-12-16T10:00:00.000Z');
    const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
    // 10:00 e 10:05 no ar; 10:20 fora; 10:25 e 10:40 no ar de novo.
    w = recordNfse(w, at(0), [ok('sefin', 200), ok('adn', 400)]);
    w = recordNfse(w, at(5), [ok('sefin', 300), ok('adn', 400)]);
    w = recordNfse(w, at(20), [down('sefin'), ok('adn', 400)]);
    w = recordNfse(w, at(25), [ok('sefin', 250), ok('adn', 400)]);
    const last = [ok('sefin', 260), ok('adn', 400)];
    w = recordNfse(w, at(40), last);
    const file = nfseFile(w, last, at(40), apis);
    expect(() => nfseFileSchema.parse(file)).not.toThrow();
    expect(file.start).toBe('2026-12-15T10:45:00.000Z');
    const sefin = file.services[0]!;
    expect(sefin.strip).toHaveLength(96);
    // Intervalos de 15 min: 10:00 a 10:15 no ar, 10:15 a 10:30 com a queda, 10:30 no ar.
    expect(sefin.strip.slice(-4)).toBe('-oxo');
    expect(sefin.uptime24h).toBe(0.8);
    expect(sefin.since).toBe(at(25));
    expect(sefin.latency.slice(-4)).toEqual([null, 250, 250, 260]);
    expect(file.services[1]?.since).toBe(at(0));
    expect(file.services[1]?.uptime7d).toBe(1);
  });
});

describe('quedas e avisos da NFS-e Nacional', () => {
  const t0 = Date.parse('2026-12-16T10:00:00.000Z');
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const rounds = (states: string[]): ReturnType<typeof parseNfseWindow>[] => {
    // Uma rodada a cada 5 min; `x` fora, `o` no ar, para a Sefin. O ADN fica no ar.
    const out = [parseNfseWindow(null)];
    states.forEach((st, i) => {
      out.push(
        recordNfse(out[out.length - 1]!, at(i * 5), [
          st === 'x' ? down('sefin') : ok('sefin'),
          ok('adn'),
        ])
      );
    });
    return out;
  };

  it('uma rodada fora sozinha não é queda; duas seguidas são', () => {
    const w = rounds(['o', 'x', 'o', 'x', 'x', 'x', 'o', 'o']);
    expect(nfseIncidents(w[w.length - 1]!)).toEqual([
      { id: 'sefin', name: 'Sefin Nacional', start: at(15), end: at(30), detail: 'ECONNREFUSED' },
    ]);
  });

  it('a queda ainda aberta tem fim nulo, e a produção restrita fica de fora', () => {
    let w = parseNfseWindow(null);
    for (const m of [0, 5]) {
      w = recordNfse(w, at(m), [down('sefin'), down('sefin-restrita'), ok('adn')]);
    }
    expect(nfseIncidents(w).map((x) => [x.id, x.end])).toEqual([['sefin', null]]);
  });

  it('duas falhas isoladas, com a coleta parada no meio, não são uma queda', () => {
    let w = parseNfseWindow(null);
    w = recordNfse(w, at(0), [down('sefin')]);
    w = recordNfse(w, at(300), [down('sefin')]);
    expect(nfseIncidents(w)).toEqual([]);
    // A segunda abre a contagem dela, e a rodada seguinte confirma a partir dali.
    w = recordNfse(w, at(305), [down('sefin')]);
    expect(nfseIncidents(w).map((x) => x.start)).toEqual([at(300)]);
    // Uma queda que já vale continua a mesma depois de uma parada.
    w = recordNfse(w, at(600), [down('sefin')]);
    expect(nfseIncidents(w).map((x) => [x.start, x.end])).toEqual([[at(300), null]]);
  });

  it('a queda de mais de 7 dias mantém o começo, também depois de terminar', () => {
    const day = 24 * 60;
    let w = parseNfseWindow(null);
    w = recordNfse(w, at(0), [ok('sefin')]);
    for (const m of [5, 10]) w = recordNfse(w, at(m), [down('sefin')]);
    for (let d = 1; d <= 9; d++) w = recordNfse(w, at(d * day), [down('sefin')]);
    // Passa pelo arquivo, como entre duas coletas.
    w = parseNfseWindow(JSON.parse(JSON.stringify(w)));
    const start = { id: 'sefin', name: 'Sefin Nacional', start: at(5), detail: 'ECONNREFUSED' };
    expect(w.rounds[0]!.at).toBe(at(2 * day));
    expect(nfseIncidents(w)).toEqual([{ ...start, end: null }]);
    expect(nfseFile(w, [down('sefin')], at(9 * day)).services[0]!.since).toBe(at(5));

    const back = recordNfse(w, at(9 * day + 5), [ok('sefin')]);
    const [event] = nfseEvents(w, back, at(9 * day + 5));
    expect(event).toMatchObject({ type: 'NFSE_RECOVERED', payload: { minutes: 9 * day } });
    const later = recordNfse(back, at(12 * day), [ok('sefin')]);
    expect(nfseIncidents(later)).toEqual([{ ...start, end: at(9 * day + 5) }]);
    // Quando a última rodada dela sai da janela, ela sai junto.
    const gone = recordNfse(later, at(17 * day), [ok('sefin')]);
    expect(nfseIncidents(gone)).toEqual([]);
    expect(gone.began).toBeUndefined();
  });

  it('avisa a queda na segunda rodada fora, e uma vez só', () => {
    const w = rounds(['o', 'x', 'x', 'x']);
    expect(nfseEvents(w[1]!, w[2]!, at(5))).toEqual([]);
    const events = nfseEvents(w[2]!, w[3]!, at(10));
    expect(events).toEqual([
      {
        type: 'NFSE_DOWN',
        serviceId: 'NFSe:sefin',
        occurredAt: at(10),
        payload: { api: 'sefin', name: 'Sefin Nacional', since: at(5), detail: 'ECONNREFUSED' },
      },
    ]);
    expect(nfseEvents(w[3]!, w[4]!, at(15))).toEqual([]);
  });

  it('o estado de agora só é queda quando ela já vale', () => {
    const w = rounds(['o', 'x', 'x', 'o']);
    expect(w.slice(1).map((x) => nfseStates(x)['NFSe:sefin'])).toEqual([
      'OPERATIONAL',
      'OPERATIONAL',
      'DOWN',
      'OPERATIONAL',
    ]);
    expect(Object.keys(nfseStates(w[1]!)).sort()).toEqual(['NFSe:adn', 'NFSe:sefin']);
  });

  it('avisa a volta com quanto tempo durou', () => {
    const w = rounds(['o', 'x', 'x', 'x', 'o']);
    expect(nfseEvents(w[4]!, w[5]!, at(20))).toEqual([
      {
        type: 'NFSE_RECOVERED',
        serviceId: 'NFSe:sefin',
        occurredAt: at(20),
        payload: { api: 'sefin', name: 'Sefin Nacional', since: at(5), until: at(20), minutes: 15 },
      },
    ]);
  });

  it('a rodada fora sozinha não avisa nem a queda nem a volta', () => {
    const w = rounds(['o', 'x', 'o']);
    expect(nfseEvents(w[1]!, w[2]!, at(5))).toEqual([]);
    expect(nfseEvents(w[2]!, w[3]!, at(10))).toEqual([]);
  });

  it('o arquivo publicado leva as quedas da semana', () => {
    const w = rounds(['o', 'x', 'x', 'o']);
    const last = w[w.length - 1]!;
    const file = nfseFile(last, [ok('sefin'), ok('adn')], at(15));
    expect(() => nfseFileSchema.parse(file)).not.toThrow();
    expect(file.incidents).toEqual([
      { id: 'sefin', name: 'Sefin Nacional', start: at(5), end: at(15), detail: 'ECONNREFUSED' },
    ]);
  });
});

describe('probeNfseUrl', () => {
  const listen = (server: Server): Promise<number> =>
    new Promise((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
    );

  it('diz que não conectou quando a porta não responde', async () => {
    const server = createServer();
    const port = await listen(server);
    await new Promise((resolve) => server.close(resolve));
    const r = await probeNfseUrl(`https://127.0.0.1:${port}/`, 2000);
    expect(r).toMatchObject({ httpStatus: null, connected: false });
    expect(classifyNfse('sefin', r)).toMatchObject({ status: 'offline', noConnection: true });
  });

  it('o tempo esgotado depois de conectar não é falha de conexão', async () => {
    const server = createServer((socket) => socket.on('error', () => {}));
    const port = await listen(server);
    try {
      const r = await probeNfseUrl(`https://127.0.0.1:${port}/`, 200);
      expect(r).toMatchObject({ httpStatus: null, connected: true });
      expect(r.error).toContain('sem resposta');
      expect(classifyNfse('sefin', r).noConnection).toBeUndefined();
    } finally {
      server.close();
    }
  });
});

describe('confirmação por uma sonda no Brasil', () => {
  const t0 = Date.parse('2026-12-16T15:00:00.000Z');
  const at = (i: number) => new Date(t0 + i * 5 * 60_000).toISOString();
  const noRoute: NfseProbeResult = {
    httpStatus: null,
    handshakeMs: null,
    responseMs: null,
    error: 'sem resposta em 15 s',
    connected: false,
  };
  const fine: NfseProbeResult = {
    httpStatus: 200,
    handshakeMs: 90,
    responseMs: 250,
    connected: true,
  };
  const measured =
    (outcome: 'ok' | 'failed'): NfseReach =>
    async (hosts) => ({
      measures: hosts.map((host) => ({
        host,
        kind: 'tcp' as const,
        connectMs: outcome === 'ok' ? 12 : null,
        firstByteMs: null,
        outcome,
        detail: 'Globalping',
      })),
    });

  /** As rodadas da coleta, como no collect.ts: mede, confere e grava. */
  async function collect(rounds: { probe: NfseProbeResult; reach: NfseReach | null }[]) {
    let window = parseNfseWindow(null);
    let daily = emptyNfseDaily();
    const events: string[] = [];
    const files = [];
    for (const [i, { probe, reach }] of rounds.entries()) {
      const { samples } = await confirmNfse(await checkNfse(NFSE_APIS, async () => probe), reach);
      const next = recordNfse(window, at(i), samples);
      const fresh = nfseEvents(window, next, at(i));
      daily = recordNfseDaily(seedNfseDaily(daily, window, '2026-12-16'), samples, fresh, at(i));
      events.push(...fresh.map((e) => `${i} ${e.type} ${String(e.payload?.api)}`));
      window = parseNfseWindow(JSON.parse(JSON.stringify(next)));
      files.push(nfseFileSchema.parse(nfseFile(window, samples, at(i))));
    }
    return { window, daily: daily.days['2026-12-16'], events, files, last: files.at(-1)! };
  }

  it('sem rota e com a sonda alcançando, não há queda nem aviso, em várias rodadas', async () => {
    const lost = { probe: noRoute, reach: measured('ok') };
    const r = await collect([{ probe: fine, reach: null }, lost, lost, lost, lost]);
    expect(r.events).toEqual([]);
    expect(r.last.incidents).toEqual([]);
    expect(r.daily).toEqual({ sefin: [1, 1, 0], adn: [1, 1, 0] });
    expect(r.window.rounds.at(-1)?.s).toEqual({});
    expect(r.last.services).toHaveLength(4);
    for (const s of r.last.services) {
      // O estado repete a última leitura, para o site antigo aberto no navegador.
      expect(s).toMatchObject({
        unread: true,
        status: 'online',
        httpStatus: null,
        responseMs: null,
        detail: NFSE_UNREAD_DETAIL,
        since: at(0),
        uptime24h: 1,
        uptime7d: 1,
      });
      expect(s.strip).not.toContain('x');
    }
  });

  it('sem nenhuma leitura antes, o arquivo publicado continua válido', async () => {
    const r = await collect([{ probe: noRoute, reach: measured('ok') }]);
    expect(r.last.services[0]).toMatchObject({ unread: true, since: null, uptime24h: null });
    expect(r.daily).toBeUndefined();
  });

  it.each<[string, NfseReach | null]>([
    ['a sonda também falha', measured('failed')],
    ['a sonda está no limite', async () => ({ measures: [], reason: 'HTTP 429' })],
    ['a sonda dá erro', () => Promise.reject<GlobalpingResult>(new Error('boom'))],
    ['a sonda está desligada', null],
  ])('sem rota e %s: vale a queda', async (_, reach) => {
    const lost = { probe: noRoute, reach };
    const r = await collect([{ probe: fine, reach }, lost, lost]);
    expect(r.events).toEqual(['2 NFSE_DOWN sefin', '2 NFSE_DOWN adn']);
    expect(r.daily).toEqual({ sefin: [1, 3, 1], adn: [1, 3, 1] });
    expect(r.last.services[0]).toMatchObject({
      status: 'offline',
      detail: 'sem resposta em 15 s',
    });
    expect(r.last.services[0]?.unread).toBeUndefined();
  });

  it('uma rodada sem leitura no meio de uma queda não a encerra', async () => {
    const lost = { probe: noRoute, reach: measured('failed') };
    const unread = { probe: noRoute, reach: measured('ok') };
    const r = await collect([lost, lost, unread, unread, lost, { probe: fine, reach: null }]);
    expect(r.events).toEqual([
      '1 NFSE_DOWN sefin',
      '1 NFSE_DOWN adn',
      '5 NFSE_RECOVERED sefin',
      '5 NFSE_RECOVERED adn',
    ]);
    expect(r.files[2]?.incidents?.map((x) => [x.start, x.end])).toEqual([
      [at(0), null],
      [at(0), null],
    ]);
    expect(r.files[2]?.services[0]).toMatchObject({ unread: true, status: 'offline' });
    expect(r.last.incidents?.map((x) => [x.id, x.start, x.end])).toEqual([
      ['sefin', at(0), at(5)],
      ['adn', at(0), at(5)],
    ]);
    expect(r.daily?.sefin).toEqual([1, 4, 1]);
  });

  it('rodadas fora separadas por uma sem leitura não fazem uma queda', async () => {
    const lost = { probe: noRoute, reach: measured('failed') };
    const r = await collect([lost, { probe: noRoute, reach: measured('ok') }, lost]);
    expect(r.events).toEqual([]);
    expect(r.last.incidents).toEqual([]);
  });

  it('só confere as APIs que falharam sem conectar', async () => {
    const reach = vi.fn(measured('ok'));
    const samples = await checkNfse(NFSE_APIS, async (url) =>
      url.includes('//sefin.nfse') ? noRoute : fine
    );
    const r = await confirmNfse(samples, reach);
    expect(reach.mock.calls).toEqual([[['sefin.nfse.gov.br:443']]]);
    expect(r.samples.map((s) => s.unread ?? false)).toEqual([true, false, false, false]);
    expect(r.note).toBe('NFS-e Nacional: sem conexão com sefin; a sonda no Brasil alcançou sefin');
    expect(describeNfse(r.samples.slice(0, 1))).toBe('NFS-e Nacional: sefin sem leitura');
  });

  it.each<[string, NfseProbeResult]>([
    ['5xx', { ...fine, httpStatus: 503 }],
    ['tempo esgotado depois de conectar', { ...noRoute, connected: true }],
    ['resposta lenta', { ...fine, responseMs: NFSE_SLOW_MS + 1 }],
    ['alerta de certificado', { ...noRoute, connected: true, responseMs: 90, tlsAlert: true }],
    ['no ar', fine],
  ])('%s não chama a sonda', async (_, probe) => {
    const reach = vi.fn(measured('ok'));
    const samples = await checkNfse(NFSE_APIS, async () => probe);
    expect(await confirmNfse(samples, reach)).toEqual({ samples, note: null });
    expect(reach).not.toHaveBeenCalled();
  });

  it('gasta um ping TCP por API, e GLOBALPING=off desliga', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) === `${GLOBALPING_API}/measurements`) {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json({ id: `id-${bodies.length}` }, { status: 202 });
      }
      return Response.json({
        status: 'finished',
        results: [{ result: { status: 'finished', timings: [{ rtt: 12 }] } }],
      });
    }) as typeof fetch;
    const samples = await checkNfse(NFSE_APIS, async () => noRoute);
    const reach = nfseReachFromEnv({}, { fetchImpl, sleep: async () => {} });
    const r = await confirmNfse(samples, reach);
    expect(r.samples.every((s) => s.unread)).toBe(true);
    expect(bodies.map((b) => [b.type, b.target])).toEqual(
      NFSE_APIS.map((a) => ['ping', new URL(a.url).hostname])
    );
    expect(nfseReachFromEnv({ GLOBALPING: 'off' })).toBeNull();
  });

  it('a janela de antes desta versão continua valendo', () => {
    const old: NfseWindowFile = {
      v: 2,
      rounds: [
        { at: at(0), s: { sefin: 'x', adn: 'o' }, ms: { sefin: null, adn: 300 } },
        { at: at(1), s: { sefin: 'x', adn: 'o' }, ms: { sefin: null, adn: 300 } },
      ],
    };
    expect(parseNfseWindow(old)).toEqual(old);
    expect(nfseIncidents(old).map((x) => [x.id, x.start, x.end])).toEqual([['sefin', at(0), null]]);
  });
});
