import { describe, expect, it } from 'vitest';
import {
  catalogHosts,
  measureAll,
  measureHost,
  PROBE_CONCURRENCY,
  type ConnectFn,
  type ProbeSocketLike,
} from '../src/brazilProbe.js';

/** Socket falso: responde `reply` depois que recebe a requisição. */
function fakeSocket(
  reply: 'ok' | 'closed' | 'never' | Error,
  onWrite?: () => void
): ProbeSocketLike {
  let respond: (() => void) | undefined;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      respond = () => {
        if (reply === 'ok') controller.enqueue(new TextEncoder().encode('HTTP/1.1 200 OK\r\n'));
        else if (reply === 'closed') controller.close();
        else if (reply instanceof Error) controller.error(reply);
      };
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write() {
      onWrite?.();
      respond?.();
    },
  });
  return { opened: Promise.resolve(), readable, writable, close: async () => {} };
}

/** Relógio que anda 10 ms a cada leitura. */
function clock() {
  let t = 0;
  return () => (t += 10);
}

describe('measureHost', () => {
  it('mede até o primeiro byte do HEAD', async () => {
    const result = await measureHost('a.gov.br:443', 1000, () => fakeSocket('ok'), clock());
    expect(result).toEqual({ firstByteMs: 10, outcome: 'ok' });
  });

  it('registra erro, conexão fechada e tempo esgotado sem rejeitar', async () => {
    const err = await measureHost('a.gov.br:443', 1000, () => fakeSocket(new Error('certificado')));
    expect(err).toMatchObject({ outcome: 'error', detail: 'certificado' });
    expect((await measureHost('a.gov.br:443', 1000, () => fakeSocket('closed'))).outcome).toBe(
      'error'
    );
    expect((await measureHost('a.gov.br:443', 20, () => fakeSocket('never'))).outcome).toBe(
      'timeout'
    );
    const boom: ConnectFn = () => {
      throw new Error('bloqueado');
    };
    expect((await measureHost('a.gov.br:443', 20, boom)).outcome).toBe('error');
  });
});

describe('measureAll', () => {
  it(`não abre mais de ${PROBE_CONCURRENCY} conexões ao mesmo tempo`, async () => {
    let open = 0;
    let peak = 0;
    const connect: ConnectFn = () => {
      open++;
      peak = Math.max(peak, open);
      const socket = fakeSocket('ok');
      return { ...socket, close: async () => void open-- };
    };
    const keys = Array.from({ length: 12 }, (_, i) => `h${i}.gov.br:443`);
    const trace = (async () => new Response('colo=GRU\nloc=BR\n')) as typeof fetch;
    const report = await measureAll(connect, keys, trace);
    expect(report).toMatchObject({ colo: 'GRU', country: 'BR' });
    expect(Object.keys(report.hosts)).toEqual(keys);
    expect(peak).toBeLessThanOrEqual(PROBE_CONCURRENCY);
  });
});

describe('catalogHosts', () => {
  it('lista os hosts de produção sem repetir', () => {
    const hosts = catalogHosts();
    expect(hosts.length).toBeGreaterThan(20);
    expect(new Set(hosts).size).toBe(hosts.length);
    expect(hosts.every((h) => /^[a-z0-9.-]+:\d+$/.test(h))).toBe(true);
  });
});
