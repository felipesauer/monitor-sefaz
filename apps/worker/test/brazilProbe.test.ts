import { describe, expect, it } from 'vitest';
import {
  catalogHosts,
  clientHello,
  measureAll,
  measureHost,
  PROBE_CONCURRENCY,
  SUBREQUEST_LIMIT,
  type ConnectFn,
  type ProbeSocketLike,
} from '../src/brazilProbe.js';

/** Socket falso: responde `reply` depois que recebe o ClientHello. */
function fakeSocket(
  reply: 'ok' | 'alert' | 'closed' | 'never' | Error,
  onWrite?: (chunk: Uint8Array) => void
): ProbeSocketLike {
  let respond: (() => void) | undefined;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      respond = () => {
        // ServerHello (registro 0x16) ou alerta (0x15).
        if (reply === 'ok')
          controller.enqueue(new Uint8Array([0x16, 0x03, 0x03, 0x00, 0x58, 0x02]));
        else if (reply === 'alert')
          controller.enqueue(new Uint8Array([0x15, 0x03, 0x03, 0x00, 0x02]));
        else if (reply === 'closed') controller.close();
        else if (reply instanceof Error) controller.error(reply);
      };
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      onWrite?.(chunk);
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
  it('mede da conexão TCP até a resposta ao ClientHello', async () => {
    let options: unknown;
    let sent: Uint8Array | undefined;
    const result = await measureHost(
      'a.gov.br:443',
      1000,
      (_address, opts) => {
        options = opts;
        return fakeSocket('ok', (chunk) => (sent = chunk));
      },
      clock()
    );
    // Relógio: começa em 10, a conexão abre em 20 e a resposta chega em 30.
    expect(result).toEqual({ firstByteMs: 20, connectMs: 10, outcome: 'ok', reply: 'handshake' });
    // TCP comum: o TLS é o ClientHello montado aqui, não o do Worker.
    expect(options).toMatchObject({ secureTransport: 'off' });
    expect(sent?.[0]).toBe(0x16);
  });

  it('conta um alerta TLS como resposta (o servidor está lá)', async () => {
    const result = await measureHost('a.gov.br:443', 1000, () => fakeSocket('alert'), clock());
    expect(result).toEqual({ firstByteMs: 20, connectMs: 10, outcome: 'ok', reply: 'alert' });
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
    expect(await measureHost('a.gov.br:443', 20, () => fakeSocket('never'))).toMatchObject({
      connectMs: expect.any(Number),
      detail: 'conectou, sem resposta ao ClientHello',
    });
    const neverOpens: ConnectFn = () => ({
      ...fakeSocket('never'),
      opened: new Promise(() => {}),
    });
    expect(await measureHost('a.gov.br:443', 20, neverOpens)).toEqual({
      firstByteMs: null,
      outcome: 'timeout',
      detail: 'sem conexão TCP',
    });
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
    expect(report).toMatchObject({ colo: 'GRU', country: 'BR', method: 'tls-hello-v1' });
    expect(Object.keys(report.hosts)).toEqual(keys);
    expect(peak).toBeLessThanOrEqual(PROBE_CONCURRENCY);
  });
});

describe('tempo de conexão', () => {
  it('desiste cedo quando a conexão TCP não abre', async () => {
    const neverOpens: ConnectFn = () => ({
      ...fakeSocket('never'),
      opened: new Promise(() => {}),
    });
    const started = Date.now();
    const result = await measureHost('a.gov.br:443', 5_000, neverOpens, undefined, 20);
    expect(result).toEqual({ firstByteMs: null, outcome: 'timeout', detail: 'sem conexão TCP' });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('com a conexão aberta, espera o prazo total pela resposta', async () => {
    const result = await measureHost('a.gov.br:443', 60, () => fakeSocket('ok'), undefined, 20);
    expect(result.outcome).toBe('ok');
  });
});

describe('segunda tentativa', () => {
  it('mede de novo, uma vez, quem esgotou o prazo e fica com a resposta', async () => {
    const calls = new Map<string, number>();
    const connect: ConnectFn = ({ hostname }) => {
      const n = (calls.get(hostname) ?? 0) + 1;
      calls.set(hostname, n);
      if (hostname === 'oscila.gov.br' && n === 1) {
        return { ...fakeSocket('never'), opened: new Promise(() => {}) };
      }
      if (hostname === 'fora.gov.br')
        return { ...fakeSocket('never'), opened: new Promise(() => {}) };
      return fakeSocket('ok');
    };
    const trace = (async () => new Response('colo=GRU\nloc=BR\n')) as typeof fetch;
    const keys = ['ok.gov.br:443', 'oscila.gov.br:443', 'fora.gov.br:443'];
    const report = await measureAll(connect, keys, trace);
    expect(report.hosts['oscila.gov.br:443']!.outcome).toBe('ok');
    expect(report.hosts['fora.gov.br:443']!.outcome).toBe('timeout');
    expect(calls.get('ok.gov.br')).toBe(1);
    expect(calls.get('oscila.gov.br')).toBe(2);
    expect(calls.get('fora.gov.br')).toBe(2);
  }, 20_000);
});

describe('limite de subrequisições', () => {
  it('só tenta de novo o que cabe no limite e não troca o tempo esgotado por erro', async () => {
    let connections = 0;
    const connect: ConnectFn = ({ hostname }) => {
      connections++;
      if (hostname.startsWith('fora'))
        return { ...fakeSocket('never'), opened: new Promise(() => {}) };
      return fakeSocket('ok');
    };
    const trace = (async () => new Response('colo=GRU\nloc=BR\n')) as typeof fetch;
    const keys = [
      ...Array.from({ length: 40 }, (_, i) => `ok${String(i).padStart(2, '0')}.gov.br:443`),
      ...Array.from({ length: 5 }, (_, i) => `fora${i}.gov.br:443`),
    ];
    const report = await measureAll(connect, keys, trace);
    // 1 trace + 45 conexões + 4 tentativas = 50.
    expect(connections).toBe(SUBREQUEST_LIMIT - 1);
    for (let i = 0; i < 5; i++) {
      expect(report.hosts[`fora${i}.gov.br:443`]!.outcome).toBe('timeout');
    }
  }, 30_000);
});

describe('clientHello', () => {
  it('monta um registro de handshake TLS com o nome do servidor (SNI)', () => {
    const hello = clientHello('nfe.sefaz.mt.gov.br', new Uint8Array(32));
    // Registro: handshake (0x16), versão 3.1, tamanho do resto.
    expect([...hello.slice(0, 3)]).toEqual([0x16, 0x03, 0x01]);
    expect((hello[3]! << 8) | hello[4]!).toBe(hello.length - 5);
    // Mensagem: ClientHello (1), tamanho em 24 bits, TLS 1.2.
    expect(hello[5]).toBe(0x01);
    expect((hello[6]! << 16) | (hello[7]! << 8) | hello[8]!).toBe(hello.length - 9);
    expect([...hello.slice(9, 11)]).toEqual([0x03, 0x03]);
    expect(new TextDecoder().decode(hello)).toContain('nfe.sefaz.mt.gov.br');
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
