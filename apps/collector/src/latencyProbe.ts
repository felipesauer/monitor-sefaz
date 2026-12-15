import tls from 'node:tls';
import { performance } from 'node:perf_hooks';

/**
 * Latência medida direto no servidor do webservice da SEFAZ, por autorizador.
 *
 * As fontes de status (IntegraNotas e portal nacional) só dão o tempo de baixar
 * a PRÓPRIA página, uma medição por documento repetida em todas as UFs. Aqui
 * abrimos uma conexão com o host do webservice de cada autorizador (o endereço
 * do catálogo) e cronometramos o handshake TLS, da conexão TCP aberta até o
 * servidor responder. Nenhum dado é enviado: a conexão fecha logo em seguida.
 *
 * Por que a conexão TCP fica de fora: vistos dos runners do GitHub, vários
 * servidores descartam os primeiros pacotes de conexão, e o sistema só tenta de
 * novo depois de 1, 3 ou 7 s. Esse tempo de espera não é o servidor respondendo.
 *
 * Por que só até o TLS: sem certificado A1, a maioria dos webservices recusa o
 * cliente no próprio handshake (alerta "certificate required" ou "handshake
 * failure"). Esse alerta já é a resposta do servidor, então medir até ele dá
 * um número comparável para todos os autorizadores. Não é o tempo de
 * processar uma nota.
 */

/** Socket mínimo de que a sonda precisa (o `TLSSocket` do Node atende). */
export interface ProbeSocket {
  on(event: 'connect' | 'secureConnect', listener: () => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
  destroy(): unknown;
}

export interface ProbeDeps {
  connect: (host: string, port: number) => ProbeSocket;
  now: () => number;
  /** Agenda `fn` para daqui a `ms` e devolve a função que cancela. */
  timer: (ms: number, fn: () => void) => () => void;
}

/**
 * Relógio de parede, não o timeout de inatividade do socket: aquele não cobre
 * o DNS e, na prática, deixava servidores mudos segurarem a coleta por ~30 s.
 */
function wallTimer(ms: number, fn: () => void): () => void {
  const t = setTimeout(fn, ms);
  t.unref();
  return () => clearTimeout(t);
}

const nodeDeps: ProbeDeps = {
  connect: (host, port) =>
    tls.connect({
      host,
      port,
      servername: host,
      // Várias SEFAZ servem cadeias ICP-Brasil incompletas; nada é enviado, então
      // aceitar a cadeia não expõe dado algum.
      rejectUnauthorized: false,
      ALPNProtocols: ['http/1.1'],
    }),
  now: () => performance.now(),
  timer: wallTimer,
};

/** `host:porta` do endereço, a chave da medição (um host serve vários documentos). */
export function hostKey(url: string): string {
  const u = new URL(url);
  return `${u.hostname}:${u.port || '443'}`;
}

/**
 * Mede conexão + handshake TLS de um host, em ms. Devolve `null` quando o
 * servidor não responde (recusa, DNS, tempo esgotado): sem resposta não há
 * latência a mostrar.
 */
export function probeHandshake(
  key: string,
  timeoutMs: number,
  deps: ProbeDeps = nodeDeps
): Promise<number | null> {
  const sep = key.lastIndexOf(':');
  const host = key.slice(0, sep);
  const port = Number(key.slice(sep + 1));

  return new Promise((resolve) => {
    let settled = false;
    let start = 0;
    let connected = false;
    const socket = deps.connect(host, port);
    const cancelTimer = deps.timer(timeoutMs, () => finish(null));
    const finish = (value: number | null): void => {
      if (settled) return;
      settled = true;
      cancelTimer();
      socket.destroy();
      resolve(value === null ? null : Math.max(0, Math.round(value)));
    };

    // O relógio começa com a conexão TCP aberta (DNS e novas tentativas de
    // conexão ficam de fora).
    socket.on('connect', () => {
      connected = true;
      start = deps.now();
    });
    socket.on('secureConnect', () => finish(deps.now() - start));
    // Alerta TLS ou reset DEPOIS da conexão: o servidor respondeu (recusou o
    // cliente sem certificado). Antes da conexão: não houve resposta.
    socket.on('error', () => finish(connected ? deps.now() - start : null));
  });
}

/**
 * Mede vários hosts, poucos de cada vez, para não abrir dezenas de conexões
 * juntas. `deadlineMs` é o teto da rodada inteira: ao estourar, devolve o que
 * já respondeu, para a medição nunca atrasar a coleta.
 */
export async function probeHosts(
  keys: Iterable<string>,
  opts: { timeoutMs: number; concurrency: number; deadlineMs?: number },
  probe: (key: string, timeoutMs: number) => Promise<number | null> = probeHandshake,
  timer: ProbeDeps['timer'] = wallTimer
): Promise<Map<string, number>> {
  const queue = [...new Set(keys)];
  const out = new Map<string, number>();
  let expired = false;
  const worker = async (): Promise<void> => {
    for (let key = queue.shift(); key !== undefined && !expired; key = queue.shift()) {
      const ms = await probe(key, opts.timeoutMs).catch(() => null);
      if (ms !== null && !expired) out.set(key, ms);
    }
  };
  const all = Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, worker));
  if (opts.deadlineMs === undefined) {
    await all;
    return out;
  }
  let cancel = (): void => {};
  const deadline = new Promise<void>((resolve) => {
    cancel = timer(opts.deadlineMs as number, () => {
      expired = true;
      resolve();
    });
  });
  await Promise.race([all, deadline]);
  cancel();
  return new Map(out);
}
