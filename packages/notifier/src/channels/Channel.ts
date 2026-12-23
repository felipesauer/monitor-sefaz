import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { DeliveryError, toDeliveryError } from './DeliveryError.js';
import { retryAfterMs } from './retryAfter.js';

/**
 * O que a entrega lê da resposta. `headers` e `text` só servem para saber quanto
 * esperar num 429; sem eles, a espera é a padrão.
 */
export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  /** `opaqueredirect` quando o runtime esconde o redirecionamento e responde status 0. */
  readonly type?: string;
  readonly headers?: { get(name: string): string | null };
  readonly text?: () => Promise<string>;
}

/** Transporte HTTP injetável (fetch nativo em prod; fake nos testes). */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    redirect?: 'manual';
  }
) => Promise<FetchResponse>;

/** Uma mensagem pronta para sair, com um ou mais eventos. */
export interface ChannelMessage {
  readonly events: readonly NotificationEventDTO[];
  send(deadline?: number): Promise<void>;
}

/**
 * Um destino de notificação. `send` resolve em sucesso e REJEITA em falha.
 * `deadline` é o instante (epoch em ms) em que a entrega deve ter terminado.
 */
export interface Channel {
  /** Um por configuração: é por ele que um aviso não entregue volta ao canal certo. */
  readonly name: string;
  send(event: NotificationEventDTO, deadline?: number): Promise<void>;
  /**
   * Junta os eventos de uma rodada em poucas mensagens. O canal que não a tem
   * recebe um `send` por evento.
   */
  messages?(events: readonly NotificationEventDTO[]): ChannelMessage[];
}

/** Teto padrão de tempo por canal em cada `notify`, contando as esperas. */
export const DEFAULT_MAX_TOTAL_MS = 30_000;
/** Quantas vezes insiste com um canal que responde 429. */
const MAX_RATE_LIMIT_RETRIES = 8;

/** Opções comuns de entrega. */
export interface DeliveryOptions {
  readonly fetchImpl?: FetchLike;
  /** Timeout por tentativa (ms). */
  readonly timeoutMs?: number;
  /**
   * Teto de tempo (ms) por canal em cada `notify`, contando as esperas de limite de
   * taxa (padrão 30 s). O que não saiu até lá conta como falha.
   */
  readonly maxTotalMs?: number;
  /** Instante (epoch em ms) em que a entrega deve ter terminado; vence o `maxTotalMs`. */
  readonly deadline?: number;
  /** Sleeper injetável do retry (não dorme nos testes). */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Relógio injetável em ms (usado na assinatura do webhook; padrão `Date.now`). */
  readonly now?: () => number;
}

/** Gera headers extras a partir do corpo já serializado (ex.: assinatura HMAC). */
export type BodyHeaders = (body: string) => Promise<Record<string, string>>;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** `fetch` default embrulhado no formato mínimo do `FetchLike`. */
const defaultFetch: FetchLike = async (url, init) => {
  const res = await fetch(url, init);
  // Só o corpo do 429 interessa; largar os outros sem ler prenderia a conexão.
  if (res.status !== 429) await res.body?.cancel().catch(() => {});
  return {
    ok: res.ok,
    status: res.status,
    type: res.type,
    headers: res.headers,
    text: () => res.text(),
  };
};

const REDIRECTS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * O Google Apps Script processa o POST e só depois redireciona, para a página em que a
 * resposta dele fica: esse 302 é uma entrega. Um script sem acesso público redireciona para
 * o login do Google, que é outro endereço e conta como falha.
 */
function isAppsScriptReply({ status, headers }: FetchResponse): boolean {
  const location = headers?.get('location');
  if (status !== 302 || !location) return false;
  try {
    const { protocol, hostname } = new URL(location);
    return protocol === 'https:' && hostname === 'script.googleusercontent.com';
  } catch {
    return false;
  }
}

/**
 * O erro de um canal que redireciona, ou `null`. Com `redirect: 'manual'`, o Node e o
 * Workers devolvem o 3xx como veio; o navegador, uma resposta opaca de status 0. O destino
 * não vai na mensagem: ele costuma repetir o segredo da URL.
 */
function redirectError({ status, type }: FetchResponse): DeliveryError | null {
  const known = REDIRECTS.has(status);
  if (!known && type !== 'opaqueredirect') return null;
  return new DeliveryError(
    `o endereço redireciona${known ? ` (HTTP ${status})` : ''} e o aviso não chega: ` +
      'configure o endereço final (com https://, por exemplo)',
    known ? status : undefined,
    true
  );
}

/**
 * POST JSON com timeout e UMA retentativa: uma falha transitória de rede não perde
 * a notificação, mas também não trava nem repete sem fim. No limite de taxa (HTTP
 * 429) espera o que o canal pedir e tenta de novo. Um redirecionamento falha na hora e
 * nunca é seguido: o `fetch` trocaria o POST por um GET sem corpo, e a página do destino
 * responderia 200 a um aviso que se perdeu. A exceção é o Google Apps Script. Nada passa do `deadline`: uma
 * espera que não cabe nele falha na hora. Lança `DeliveryError` (sem a URL) na falha
 * definitiva; quem orquestra (Notifier) isola cada entrega. `bodyHeaders`, se vier, é
 * chamado uma vez com o corpo serializado e seus headers vão em todas as tentativas
 * (o webhook genérico usa isso para assinar).
 */
export async function postJson(
  url: string,
  payload: unknown,
  opts: DeliveryOptions = {},
  bodyHeaders?: BodyHeaders
): Promise<void> {
  if (!isHttpUrl(url)) throw new DeliveryError('URL inválida');
  const doFetch = opts.fetchImpl ?? defaultFetch;
  const sleep = opts.sleep ?? defaultSleep;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const body = JSON.stringify(payload);
  const headers = {
    'Content-Type': 'application/json',
    ...(bodyHeaders ? await bodyHeaders(body) : {}),
  };

  const deadline = opts.deadline ?? Date.now() + (opts.maxTotalMs ?? DEFAULT_MAX_TOTAL_MS);

  let failures = 0;
  let rateLimited = 0;
  for (;;) {
    let error: DeliveryError;
    let wait = 500; // espera curta antes da única retentativa
    try {
      const attemptMs = Math.min(timeoutMs, deadline - Date.now());
      const res = await withTimeout(async (signal) => {
        const answer = await doFetch(url, {
          method: 'POST',
          headers,
          body,
          signal,
          redirect: 'manual',
        });
        if (isAppsScriptReply(answer)) return { ok: true, status: 200, retryAfter: null };
        const redirected = redirectError(answer);
        if (redirected) throw redirected;
        const { ok, status } = answer;
        return { ok, status, retryAfter: status === 429 ? await retryAfterMs(answer) : null };
      }, attemptMs);
      if (res.ok) return;
      error = new DeliveryError(`HTTP ${res.status}`, res.status);
      if (res.status === 429) {
        rateLimited += 1;
        wait = res.retryAfter ?? 1000 * 2 ** (rateLimited - 1);
      } else {
        failures += 1;
      }
    } catch (err) {
      error = toDeliveryError(err, 'erro de rede');
      failures += 1;
    }
    if (error.permanent || failures > 1 || rateLimited > MAX_RATE_LIMIT_RETRIES) throw error;
    if (Date.now() + wait >= deadline) throw error;
    await sleep(wait);
  }
}

function isHttpUrl(url: string): boolean {
  try {
    return /^https?:$/.test(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** Roda a tarefa e a cancela, com erro, se ela não terminar dentro de `ms`. */
async function withTimeout<T>(task: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new DeliveryError(`timeout após ${ms}ms`));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([task(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
