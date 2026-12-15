import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { hostKey, probeHandshake, probeHosts, type ProbeDeps } from '../src/latencyProbe.js';

/** Socket falso: o teste dispara os eventos e avança o relógio. */
class FakeSocket extends EventEmitter {
  public destroyed = false;
  public timeoutMs = 0;
  public timerCancelled = false;
  public onTimeout: () => void = () => {};
  public destroy(): this {
    this.destroyed = true;
    return this;
  }
}

function fake() {
  let clock = 0;
  const socket = new FakeSocket();
  const calls: string[] = [];
  const deps: ProbeDeps = {
    connect: (host, port) => {
      calls.push(`${host}:${port}`);
      return socket;
    },
    now: () => clock,
    timer: (ms, fn) => {
      socket.timeoutMs = ms;
      socket.onTimeout = fn;
      return () => {
        socket.timerCancelled = true;
      };
    },
  };
  return { socket, deps, calls, tick: (ms: number) => (clock += ms) };
}

describe('hostKey', () => {
  it('usa host e porta, com 443 por padrão', () => {
    expect(hostKey('https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeStatusServico4')).toBe(
      'nfe.sefaz.mt.gov.br:443'
    );
    expect(hostKey('https://exemplo.gov.br:8443/ws')).toBe('exemplo.gov.br:8443');
  });
});

describe('probeHandshake', () => {
  it('mede da resolução do DNS até o fim do handshake', async () => {
    const f = fake();
    const result = probeHandshake('nfe.sefaz.mt.gov.br:443', 5000, f.deps);
    f.tick(40); // DNS não conta
    f.socket.emit('lookup');
    f.tick(30);
    f.socket.emit('connect');
    f.tick(55.4);
    f.socket.emit('secureConnect');
    await expect(result).resolves.toBe(85);
    expect(f.calls).toEqual(['nfe.sefaz.mt.gov.br:443']);
    expect(f.socket.destroyed).toBe(true);
    expect(f.socket.timeoutMs).toBe(5000);
    expect(f.socket.timerCancelled).toBe(true);
  });

  it('conta o alerta TLS depois da conexão como resposta do servidor', async () => {
    const f = fake();
    const result = probeHandshake('h:443', 5000, f.deps);
    f.socket.emit('lookup');
    f.tick(20);
    f.socket.emit('connect');
    f.tick(60);
    f.socket.emit('error', new Error('tlsv13 alert certificate required'));
    await expect(result).resolves.toBe(80);
  });

  it('devolve null sem conexão ou com o tempo esgotado', async () => {
    const refused = fake();
    const r1 = probeHandshake('h:443', 5000, refused.deps);
    refused.socket.emit('error', new Error('ECONNREFUSED'));
    await expect(r1).resolves.toBeNull();

    const slow = fake();
    const r2 = probeHandshake('h:443', 5000, slow.deps);
    slow.socket.emit('connect');
    slow.socket.onTimeout();
    await expect(r2).resolves.toBeNull();
    expect(slow.socket.destroyed).toBe(true);
  });

  it('o tempo esgotado vale mesmo antes da conexão (DNS ou SYN sem resposta)', async () => {
    const f = fake();
    const result = probeHandshake('mudo:443', 5000, f.deps);
    f.socket.onTimeout(); // nem lookup nem connect aconteceram
    await expect(result).resolves.toBeNull();
    expect(f.socket.destroyed).toBe(true);
  });
});

describe('probeHosts', () => {
  it('mede cada host uma vez e deixa de fora quem não respondeu', async () => {
    const seen: string[] = [];
    const result = await probeHosts(
      ['a:443', 'b:443', 'a:443', 'c:443'],
      { timeoutMs: 1000, concurrency: 2 },
      async (key) => {
        seen.push(key);
        if (key === 'b:443') return null;
        if (key === 'c:443') throw new Error('boom');
        return 120;
      }
    );
    expect(seen.sort()).toEqual(['a:443', 'b:443', 'c:443']);
    expect([...result]).toEqual([['a:443', 120]]);
  });
});

describe('probeHosts com teto da rodada', () => {
  it('devolve quem já respondeu quando o teto estoura', async () => {
    let fireDeadline: () => void = () => {};
    let cancelled = false;
    const started: string[] = [];
    const pending: Array<(v: number | null) => void> = [];
    const result = probeHosts(
      ['rapido:443', 'mudo:443', 'depois:443'],
      { timeoutMs: 5000, concurrency: 2, deadlineMs: 10_000 },
      (key) => {
        started.push(key);
        if (key === 'rapido:443') return Promise.resolve(90);
        return new Promise((resolve) => pending.push(resolve));
      },
      (ms, fn) => {
        expect(ms).toBe(10_000);
        fireDeadline = fn;
        return () => {
          cancelled = true;
        };
      }
    );
    await new Promise((r) => setImmediate(r));
    fireDeadline();
    const measured = await result;
    expect([...measured]).toEqual([['rapido:443', 90]]);
    // Resposta que chega depois do teto não entra na rodada.
    pending.forEach((resolve) => resolve(50));
    await new Promise((r) => setImmediate(r));
    expect([...measured]).toEqual([['rapido:443', 90]]);
    expect(started).toEqual(['rapido:443', 'mudo:443', 'depois:443']);
    expect(cancelled).toBe(true);
  });

  it('sem estourar o teto, cancela o relógio e devolve tudo', async () => {
    let cancelled = false;
    const measured = await probeHosts(
      ['a:443', 'b:443'],
      { timeoutMs: 5000, concurrency: 2, deadlineMs: 10_000 },
      async () => 100,
      () => () => {
        cancelled = true;
      }
    );
    expect(measured.size).toBe(2);
    expect(cancelled).toBe(true);
  });
});
