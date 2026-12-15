import { Catalog, Environment } from '@monitor-sefaz/catalog';

/**
 * Experimento: medir a latência dos servidores da SEFAZ a partir do Brasil.
 *
 * A sonda da coleta roda no GitHub Actions, nos EUA. Aqui a medição roda num
 * Worker à parte (`src/probeWorker.ts`, `wrangler deploy --env probe`) com
 * posicionamento fixo perto de São Paulo, e devolve os números junto com o
 * datacenter de onde as conexões saíram.
 *
 * O que a primeira tentativa ensinou: o `opened` do TLS no Worker resolve
 * antes do handshake (o TLS dava 0 ms), e o runtime só abre umas 6 conexões de
 * saída por vez (o TCP crescia na ordem da fila). Por isso a medida aqui é o
 * tempo até o primeiro byte de um `HEAD /` pelo TLS (TCP, TLS e uma ida e
 * volta HTTP), com no máximo 5 hosts por vez.
 */

/** O mínimo do socket do Cloudflare que a medição usa (os testes passam um falso). */
export interface ProbeSocketLike {
  readonly opened: Promise<unknown>;
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  close(): Promise<void>;
}

export type ConnectFn = (
  address: { hostname: string; port: number },
  options: { secureTransport: 'on'; allowHalfOpen: boolean }
) => ProbeSocketLike;

export interface HostMeasure {
  /** Até o primeiro byte da resposta HTTP, em ms; `null` sem resposta. */
  readonly firstByteMs: number | null;
  readonly outcome: 'ok' | 'error' | 'timeout';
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

/** Mede um `host:porta`: conexão TLS, `HEAD /` e o primeiro byte. Nunca rejeita. */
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
      { secureTransport: 'on', allowHalfOpen: false }
    );
    const request = `HEAD / HTTP/1.1\r\nHost: ${hostname}\r\nConnection: close\r\n\r\n`;
    const exchange = (async () => {
      const writer = socket!.writable.getWriter();
      await writer.write(new TextEncoder().encode(request));
      writer.releaseLock();
      const reader = socket!.readable.getReader();
      const first = await reader.read();
      reader.releaseLock();
      if (first.done) throw new Error('conexão fechada sem resposta');
      return now() - t0;
    })();
    const result = await withTimeout(
      exchange.catch((err: unknown) => ({ err })),
      timeoutMs
    );
    if (result === TIMEOUT) return { firstByteMs: null, outcome: 'timeout' };
    if (typeof result !== 'number') {
      return { firstByteMs: null, outcome: 'error', detail: shortError(result.err) };
    }
    return { firstByteMs: result, outcome: 'ok' };
  } catch (err) {
    return { firstByteMs: null, outcome: 'error', detail: shortError(err) };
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
export async function whereAmI(
  fetchImpl: typeof fetch = fetch
): Promise<{ colo: string | null; country: string | null }> {
  try {
    const res = await fetchImpl('https://www.cloudflare.com/cdn-cgi/trace');
    const text = await res.text();
    return {
      colo: /^colo=(\w+)$/m.exec(text)?.[1] ?? null,
      country: /^loc=(\w+)$/m.exec(text)?.[1] ?? null,
    };
  } catch {
    return { colo: null, country: null };
  }
}

/** Hosts medidos ao mesmo tempo: abaixo do limite de conexões de saída do runtime. */
export const PROBE_CONCURRENCY = 5;
const HOST_TIMEOUT_MS = 8_000;

/** Mede todos os hosts do catálogo, `PROBE_CONCURRENCY` por vez. */
export async function measureAll(
  connectFn: ConnectFn,
  keys: readonly string[] = catalogHosts(),
  fetchImpl: typeof fetch = fetch
): Promise<ProbeReport> {
  const where = await whereAmI(fetchImpl);
  const results = new Map<string, HostMeasure>();
  let next = 0;
  const workers = Array.from({ length: Math.min(PROBE_CONCURRENCY, keys.length) }, async () => {
    while (next < keys.length) {
      const key = keys[next++]!;
      results.set(key, await measureHost(key, HOST_TIMEOUT_MS, connectFn));
    }
  });
  await Promise.all(workers);
  return {
    measuredAt: new Date().toISOString(),
    ...where,
    hosts: Object.fromEntries(keys.map((key) => [key, results.get(key)!])),
  };
}
