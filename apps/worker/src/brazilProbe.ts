import { connect } from 'cloudflare:sockets';
import { Catalog, Environment } from '@monitor-sefaz/catalog';

/**
 * Experimento: medir a latência dos servidores da SEFAZ a partir do Brasil.
 *
 * A sonda da coleta roda no GitHub Actions, nos EUA, e mede o caminho até lá.
 * Um Durable Object criado com `locationHint: 'sam'` fica num datacenter da
 * Cloudflare na América do Sul, e as conexões que ele abre saem de lá. Aqui ele
 * mede TCP e handshake TLS de cada host do catálogo, do mesmo jeito que a sonda
 * da coleta, e devolve os números com o datacenter onde rodou.
 *
 * O Worker do Cloudflare não deixa desligar a verificação do certificado, e a
 * cadeia ICP-Brasil de vários servidores não é aceita: aí o handshake falha
 * depois que o certificado chega. O tempo até essa falha também fica
 * registrado, separado, para decidir se ele serve como medida.
 */

/** O mínimo do socket do Cloudflare que a medição usa (os testes passam um falso). */
export interface ProbeSocketLike {
  readonly opened: Promise<unknown>;
  startTls(): ProbeSocketLike;
  close(): Promise<void>;
}

export type ConnectFn = (
  address: { hostname: string; port: number },
  options: { secureTransport: 'starttls'; allowHalfOpen: boolean }
) => ProbeSocketLike;

export interface HostMeasure {
  /** Conexão TCP, em ms; `null` se nem conectou. */
  readonly tcpMs: number | null;
  /** Do início do TLS até o handshake terminar (ou falhar), em ms. */
  readonly tlsMs: number | null;
  readonly outcome: 'ok' | 'tls-error' | 'tcp-error' | 'timeout';
  /** Mensagem do erro, curta, para entender as falhas. */
  readonly detail?: string;
}

const TIMEOUT = Symbol('timeout');

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<typeof TIMEOUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function shortError(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 120);
}

/** Mede um `host:porta`. Nunca rejeita. */
export async function measureHost(
  key: string,
  timeoutMs: number,
  connectFn: ConnectFn,
  now: () => number = () => Date.now()
): Promise<HostMeasure> {
  const [hostname, portText] = key.split(':');
  const port = Number(portText ?? '443');
  let socket: ProbeSocketLike | null = null;
  try {
    const t0 = now();
    socket = connectFn(
      { hostname: hostname!, port },
      { secureTransport: 'starttls', allowHalfOpen: false }
    );
    const tcp = await withTimeout(
      socket.opened.then(
        () => null,
        (err: unknown) => err
      ),
      timeoutMs
    );
    if (tcp === TIMEOUT) return { tcpMs: null, tlsMs: null, outcome: 'timeout' };
    if (tcp !== null)
      return { tcpMs: null, tlsMs: null, outcome: 'tcp-error', detail: shortError(tcp) };
    const t1 = now();
    const tls = socket.startTls();
    socket = tls;
    const done = await withTimeout(
      tls.opened.then(
        () => null,
        (err: unknown) => err
      ),
      timeoutMs
    );
    const t2 = now();
    if (done === TIMEOUT) return { tcpMs: t1 - t0, tlsMs: null, outcome: 'timeout' };
    if (done !== null) {
      return { tcpMs: t1 - t0, tlsMs: t2 - t1, outcome: 'tls-error', detail: shortError(done) };
    }
    return { tcpMs: t1 - t0, tlsMs: t2 - t1, outcome: 'ok' };
  } catch (err) {
    return { tcpMs: null, tlsMs: null, outcome: 'tcp-error', detail: shortError(err) };
  } finally {
    void socket?.close().catch(() => {});
  }
}

/** Os `host:porta` de produção do catálogo, sem repetir. */
export function catalogHosts(): string[] {
  const hosts = new Set<string>();
  for (const endpoint of new Catalog().listAll(Environment.Production)) {
    const match = /^https:\/\/([^/:]+)(?::(\d+))?/i.exec(endpoint.url);
    if (match) hosts.add(`${match[1]!.toLowerCase()}:${match[2] ?? '443'}`);
  }
  return [...hosts].sort();
}

export interface ProbeReport {
  readonly measuredAt: string;
  /** Datacenter da Cloudflare de onde as conexões saíram (ex.: GRU). */
  readonly colo: string | null;
  /** País desse datacenter, pelo trace da Cloudflare (ex.: BR). */
  readonly country: string | null;
  readonly hosts: Record<string, HostMeasure>;
}

/** Datacenter e país de onde este código está rodando, pelo `cdn-cgi/trace`. */
async function whereAmI(): Promise<{ colo: string | null; country: string | null }> {
  try {
    const res = await fetch('https://www.cloudflare.com/cdn-cgi/trace');
    const text = await res.text();
    return {
      colo: /^colo=(\w+)$/m.exec(text)?.[1] ?? null,
      country: /^loc=(\w+)$/m.exec(text)?.[1] ?? null,
    };
  } catch {
    return { colo: null, country: null };
  }
}

/** Uma medição a cada tanto: chamar mais vezes devolve a última. */
export const PROBE_REUSE_MS = 60_000;
const HOST_TIMEOUT_MS = 10_000;

/**
 * O Durable Object que mede. Fica na América do Sul porque o Worker o cria com
 * `locationHint: 'sam'`; a primeira criação fixa o lugar dele para sempre.
 */
export class BrazilProbe {
  private last: ProbeReport | null = null;
  private running: Promise<ProbeReport> | null = null;

  constructor(_state: DurableObjectState, _env: unknown) {}

  public async fetch(): Promise<Response> {
    const report = await this.report();
    return new Response(JSON.stringify(report), {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  private async report(): Promise<ProbeReport> {
    if (this.last && Date.now() - Date.parse(this.last.measuredAt) < PROBE_REUSE_MS) {
      return this.last;
    }
    this.running ??= this.measure().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async measure(): Promise<ProbeReport> {
    const where = await whereAmI();
    const keys = catalogHosts();
    const results = await Promise.all(
      keys.map((key) => measureHost(key, HOST_TIMEOUT_MS, connect as unknown as ConnectFn))
    );
    const report: ProbeReport = {
      measuredAt: new Date().toISOString(),
      ...where,
      hosts: Object.fromEntries(keys.map((key, i) => [key, results[i]!])),
    };
    this.last = report;
    return report;
  }
}

export interface ProbeEnv {
  BRAZIL_PROBE?: DurableObjectNamespace;
}

/** `GET /probe/latency`: pede a medição ao Durable Object da América do Sul. */
export async function handleBrazilProbe(env: ProbeEnv): Promise<Response | null> {
  if (!env.BRAZIL_PROBE) return null;
  const id = env.BRAZIL_PROBE.idFromName('sam-v1');
  const stub = env.BRAZIL_PROBE.get(id, { locationHint: 'sam' });
  return stub.fetch('https://probe.internal/');
}
