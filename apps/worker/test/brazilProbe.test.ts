import { describe, expect, it } from 'vitest';
import {
  catalogHosts,
  measureHost,
  type ConnectFn,
  type ProbeSocketLike,
} from '../src/brazilProbe.js';
import worker from '../src/index.js';

function fakeSocket(opened: Promise<unknown>, tls?: ProbeSocketLike): ProbeSocketLike {
  return {
    opened,
    startTls: () => tls ?? fakeSocket(Promise.resolve()),
    close: async () => {},
  };
}

/** Relógio que anda 10 ms a cada leitura. */
function clock() {
  let t = 0;
  return () => (t += 10);
}

describe('measureHost', () => {
  it('separa TCP e TLS', async () => {
    const connect: ConnectFn = () => fakeSocket(Promise.resolve());
    expect(await measureHost('a.gov.br:443', 1000, connect, clock())).toEqual({
      tcpMs: 10,
      tlsMs: 10,
      outcome: 'ok',
    });
  });

  it('registra a falha do TLS com o tempo até ela', async () => {
    const tls = fakeSocket(Promise.reject(new Error('certificate unknown')));
    const connect: ConnectFn = () => fakeSocket(Promise.resolve(), tls);
    const result = await measureHost('a.gov.br:443', 1000, connect, clock());
    expect(result).toMatchObject({ tcpMs: 10, tlsMs: 10, outcome: 'tls-error' });
    expect(result.detail).toContain('certificate');
  });

  it('esgota o tempo e não rejeita quando o connect explode', async () => {
    const never = new Promise(() => {});
    expect((await measureHost('a.gov.br:443', 20, () => fakeSocket(never))).outcome).toBe(
      'timeout'
    );
    const boom: ConnectFn = () => {
      throw new Error('bloqueado');
    };
    expect((await measureHost('a.gov.br:443', 20, boom)).outcome).toBe('tcp-error');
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

describe('/probe/latency', () => {
  it('responde 404 sem o Durable Object configurado', async () => {
    const res = await worker.fetch(new Request('https://worker.example/probe/latency'), {});
    expect(res.status).toBe(404);
  });
});
