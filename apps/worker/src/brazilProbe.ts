import { Catalog, Environment } from '@monitor-sefaz/catalog';

/**
 * Experimento: medir a latência dos servidores da SEFAZ a partir do Brasil.
 *
 * A sonda da coleta roda no GitHub Actions, nos EUA. Aqui a medição roda num
 * Worker à parte (`src/probeWorker.ts`, `wrangler deploy --env probe`) com
 * posicionamento fixo perto de São Paulo, e devolve os números junto com o
 * datacenter de onde as conexões saíram.
 *
 * Como mede: abre uma conexão TCP comum na porta 443, manda um ClientHello de
 * TLS montado aqui e cronometra até o primeiro byte que o servidor devolve
 * (ServerHello ou alerta). Isso dá a conexão TCP mais uma ida e volta, sem
 * depender da pilha TLS do Worker.
 *
 * Por que não o TLS do próprio Worker: ele não confia na raiz da ICP-Brasil nem
 * aceita parte das cifras antigas, então MG, PR, MS, MT, AM e GO caíam em "Stream
 * was cancelled" ou em tempo esgotado. E o `HEAD /` que vinha depois somava o
 * tempo de a aplicação responder (alguns servidores levavam segundos), o que não
 * é latência de rede. O runtime só abre umas 6 conexões de saída por vez, por
 * isso no máximo 5 hosts por vez.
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
  options: { secureTransport: 'off'; allowHalfOpen: boolean }
) => ProbeSocketLike;

export interface HostMeasure {
  /** Da conexão TCP até o primeiro byte da resposta ao ClientHello, em ms; `null` sem resposta. */
  readonly firstByteMs: number | null;
  /**
   * Só a conexão TCP (o `opened` do socket), em ms. Vem também quando o
   * servidor aceita a conexão mas não responde ao ClientHello, que é o caso de
   * alguns servidores vistos de São Paulo: a coleta usa este número para não
   * deixá-los sem medida.
   */
  readonly connectMs?: number;
  readonly outcome: 'ok' | 'error' | 'timeout';
  /** O que o servidor devolveu: o começo do handshake TLS ou um alerta TLS. */
  readonly reply?: 'handshake' | 'alert' | 'other';
  /** Mensagem do erro, curta, para entender as falhas. */
  readonly detail?: string;
}

const TIMEOUT = Symbol('timeout');
const OPENED = Symbol('opened');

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

/** Cifras que os servidores da SEFAZ aceitam (TLS 1.2, ECDHE e RSA). */
const CIPHER_SUITES = [
  0xc02f, 0xc030, 0xc02b, 0xc02c, 0x009c, 0x009d, 0xc013, 0xc014, 0x002f, 0x0035,
];

function u16(n: number): number[] {
  return [(n >> 8) & 0xff, n & 0xff];
}

function u24(n: number): number[] {
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function extension(type: number, body: number[]): number[] {
  return [...u16(type), ...u16(body.length), ...body];
}

/**
 * Um ClientHello de TLS 1.2 com SNI, o mesmo que um navegador antigo mandaria.
 * Só serve para o servidor responder; a conexão é fechada logo depois.
 */
export function clientHello(
  hostname: string,
  random: Uint8Array = crypto.getRandomValues(new Uint8Array(32))
): Uint8Array {
  const name = [...new TextEncoder().encode(hostname)];
  const sni = extension(0x0000, [...u16(name.length + 3), 0x00, ...u16(name.length), ...name]);
  const groups = extension(0x000a, [...u16(6), 0x00, 0x1d, 0x00, 0x17, 0x00, 0x18]);
  const pointFormats = extension(0x000b, [0x01, 0x00]);
  const signatures = [0x0401, 0x0501, 0x0601, 0x0804, 0x0805, 0x0806, 0x0403, 0x0503, 0x0201];
  const sigAlgs = extension(0x000d, [...u16(signatures.length * 2), ...signatures.flatMap(u16)]);
  const extensions = [...sni, ...groups, ...pointFormats, ...sigAlgs];
  const body = [
    0x03,
    0x03,
    ...random,
    0x00,
    ...u16(CIPHER_SUITES.length * 2),
    ...CIPHER_SUITES.flatMap(u16),
    0x01,
    0x00,
    ...u16(extensions.length),
    ...extensions,
  ];
  const handshake = [0x01, ...u24(body.length), ...body];
  return new Uint8Array([0x16, 0x03, 0x01, ...u16(handshake.length), ...handshake]);
}

function replyKind(first: Uint8Array): HostMeasure['reply'] {
  if (first[0] === 0x16) return 'handshake';
  if (first[0] === 0x15) return 'alert';
  return 'other';
}

/**
 * Mede um `host:porta`: conexão TCP, ClientHello e o primeiro byte da resposta.
 * Nunca rejeita. Sem a conexão TCP aberta em `connectTimeoutMs`, desiste antes
 * do prazo total: os servidores que recusam a Cloudflare nem abrem a conexão, e
 * esperar o prazo inteiro por eles segurava a vez dos outros.
 */
export async function measureHost(
  key: string,
  timeoutMs: number,
  connectFn: ConnectFn,
  now: () => number = () => Date.now(),
  connectTimeoutMs: number = timeoutMs
): Promise<HostMeasure> {
  const [hostname, portText] = key.split(':');
  const port = Number(portText ?? '443');
  let socket: ProbeSocketLike | null = null;
  let connectMs: number | undefined;
  const withConnect = (m: HostMeasure): HostMeasure =>
    connectMs === undefined ? m : { ...m, connectMs };
  try {
    const t0 = now();
    socket = connectFn(
      { hostname: hostname!, port },
      { secureTransport: 'off', allowHalfOpen: false }
    );
    socket.opened.then(
      () => {
        connectMs = now() - t0;
      },
      () => {}
    );
    const exchange = (async () => {
      const writer = socket!.writable.getWriter();
      await writer.write(clientHello(hostname!));
      writer.releaseLock();
      const reader = socket!.readable.getReader();
      const first = await reader.read();
      reader.releaseLock();
      if (first.done) throw new Error('conexão fechada sem resposta');
      return { ms: now() - t0, reply: replyKind(first.value) };
    })();
    // Sem conexão aberta no prazo curto, o resultado é o mesmo do prazo total.
    const noConnection = withTimeout(
      socket.opened.then(
        () => OPENED,
        () => OPENED
      ),
      connectTimeoutMs
    ).then((r) => (r === TIMEOUT ? TIMEOUT : new Promise<never>(() => {})));
    const result = await Promise.race([
      withTimeout(
        exchange.catch((err: unknown) => ({ err })),
        timeoutMs
      ),
      noConnection,
    ]);
    if (result === TIMEOUT) {
      return withConnect({
        firstByteMs: null,
        outcome: 'timeout',
        detail:
          connectMs === undefined ? 'sem conexão TCP' : 'conectou, sem resposta ao ClientHello',
      });
    }
    if ('err' in result) {
      return withConnect({ firstByteMs: null, outcome: 'error', detail: shortError(result.err) });
    }
    return withConnect({ firstByteMs: result.ms, outcome: 'ok', reply: result.reply });
  } catch (err) {
    return withConnect({ firstByteMs: null, outcome: 'error', detail: shortError(err) });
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

/** Muda quando o jeito de medir muda, para não misturar números de métodos diferentes. */
export const PROBE_METHOD = 'tls-hello-v1';

export interface ProbeReport {
  readonly measuredAt: string;
  /** Como foi medido (`PROBE_METHOD`). */
  readonly method: string;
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
/**
 * Subrequisições que o plano gratuito deixa uma invocação fazer: cada conexão
 * conta uma, e o trace do datacenter mais uma. Passando disso, a conexão falha
 * na hora com "Too many subrequests".
 */
export const SUBREQUEST_LIMIT = 50;
const HOST_TIMEOUT_MS = 8_000;
/** Prazo para a conexão TCP abrir; quem não abre nisso não abriria nos 8 s. */
export const CONNECT_TIMEOUT_MS = 3_000;

/** Mede `keys`, `PROBE_CONCURRENCY` por vez. */
async function measurePass(
  keys: readonly string[],
  connectFn: ConnectFn,
  now: () => number
): Promise<Map<string, HostMeasure>> {
  const results = new Map<string, HostMeasure>();
  let next = 0;
  const workers = Array.from({ length: Math.min(PROBE_CONCURRENCY, keys.length) }, async () => {
    while (next < keys.length) {
      const key = keys[next++]!;
      results.set(key, await measureHost(key, HOST_TIMEOUT_MS, connectFn, now, CONNECT_TIMEOUT_MS));
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Mede todos os hosts do catálogo, `PROBE_CONCURRENCY` por vez, e tenta de novo,
 * uma vez, os que esgotaram o prazo. Na primeira passada, de 8 a 20 dos 40 hosts
 * variavam entre responder e não responder de uma coleta para a outra; a segunda
 * tentativa fica com a medida que respondeu.
 *
 * A segunda passada cabe no que sobra de `SUBREQUEST_LIMIT`: com 40 hosts, são
 * 9 tentativas. Antes, as que passavam do limite voltavam com o erro "Too many
 * subrequests" no lugar do tempo esgotado da primeira passada.
 */
export async function measureAll(
  connectFn: ConnectFn,
  keys: readonly string[] = catalogHosts(),
  fetchImpl: typeof fetch = fetch,
  now: () => number = () => Date.now()
): Promise<ProbeReport> {
  const where = await whereAmI(fetchImpl);
  const results = await measurePass(keys, connectFn, now);
  const budget = Math.max(0, SUBREQUEST_LIMIT - 1 - keys.length);
  const retry = keys.filter((key) => results.get(key)?.outcome === 'timeout').slice(0, budget);
  if (retry.length > 0) {
    const second = await measurePass(retry, connectFn, now);
    for (const [key, measure] of second) {
      if (measure.outcome === 'ok') results.set(key, measure);
    }
  }
  return {
    measuredAt: new Date().toISOString(),
    method: PROBE_METHOD,
    ...where,
    hosts: Object.fromEntries(keys.map((key) => [key, results.get(key)!])),
  };
}
