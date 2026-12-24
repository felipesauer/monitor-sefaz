import {
  PUSH_KEY_PREFIX,
  PUSH_VAPID_KEY,
  vapidKeysSchema,
  pushRecordSchema,
  pushSubscribeRequestSchema,
  pushUnsubscribeRequestSchema,
  type PushRecordDTO,
} from '@monitor-sefaz/contracts';
import { PUSH_CLIENT_BUCKETS, type PushQuota, type PushWriteKind } from './pushQuota.js';

/**
 * Cadastro dos avisos no navegador (Web Push). O Worker só guarda a assinatura
 * no KV, uma chave por endpoint; quem entrega os avisos é a coleta do Actions
 * (`apps/collector/src/webPush.ts`), porque cifrar e assinar cada aviso não cabe
 * nos 10 ms de CPU por requisição do plano Free.
 */
export interface PushEnv {
  HISTORY?: KVNamespace;
  /** Limite por IP (`[[ratelimits]]` no wrangler.toml). Ausente em dev e nos testes. */
  PUSH_LIMITER?: RateLimit;
  /** Orçamento diário de gravações (`pushQuota.ts`). Ausente em dev e nos testes. */
  PUSH_QUOTA?: DurableObjectNamespace<PushQuota>;
}

/**
 * Prazo da assinatura no KV. Cada gravação recomeça a contagem; a de um navegador
 * que não volta mais ao site sai sozinha.
 */
export const PUSH_TTL_SECONDS = 180 * 24 * 60 * 60;
/**
 * O site reenviou a mesma lista: só regrava, para renovar o prazo, se a última
 * gravação já tem este tempo. Assim o reenvio a cada visita não gasta a cota.
 */
export const PUSH_RENEW_AFTER_MS = 30 * 24 * 60 * 60_000;

/** Corpo maior que isto não é uma assinatura: recusa sem ler. */
export const PUSH_MAX_BODY_BYTES = 4096;

/** Hex do SHA-256 do endpoint: a chave fica curta e não expõe a URL. */
export async function pushKeyFor(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return PUSH_KEY_PREFIX + hex;
}

export type PushResult =
  | { readonly ok: true; readonly status: number; readonly body: Record<string, unknown> }
  | { readonly ok: false; readonly status: number; readonly error: string };

async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get('Content-Length') ?? '0');
  if (length > PUSH_MAX_BODY_BYTES) throw new Error('corpo grande demais');
  // O tamanho declarado pode faltar ou mentir: para de ler assim que passa do limite.
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > PUSH_MAX_BODY_BYTES) throw new Error('corpo grande demais');
    text += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as unknown;
}

/**
 * Quem está pedindo, para os limites. Em IPv6 vale o /64, a rede que o provedor
 * entrega a cada casa ou aparelho: os endereços dentro dela são da mesma pessoa.
 */
export function clientKey(ip: string | null): string {
  if (!ip) return 'sem-ip';
  // IPv4, ou IPv4 escrito dentro de um IPv6 (`::ffff:203.0.113.9`).
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);
  const [head = '', tail] = ip.toLowerCase().split('::');
  const groups = head.split(':');
  if (tail !== undefined) {
    const after = tail ? tail.split(':') : [];
    const zeros = 8 - groups.length - after.length;
    groups.push(...Array<string>(Math.max(zeros, 0)).fill('0'), ...after);
  }
  const network = groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0');
  return `${network.join(':')}::/64`;
}

/** A faixa do cliente no orçamento diário: um número, de onde não se volta ao endereço. */
export async function clientBucket(client: string): Promise<number> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(client));
  return new DataView(digest).getUint32(0) % PUSH_CLIENT_BUCKETS;
}

/** O cliente de um pedido, pelo endereço que o Cloudflare informa. */
export const clientOf = (request: Request): string =>
  clientKey(request.headers.get('CF-Connecting-IP'));

async function allowed(request: Request, env: PushEnv): Promise<boolean> {
  if (!env.PUSH_LIMITER) return true;
  const { success } = await env.PUSH_LIMITER.limit({ key: clientOf(request) });
  return success;
}

/** Reserva uma gravação no orçamento do dia, logo antes de gravar. */
async function withinDailyQuota(
  request: Request,
  env: PushEnv,
  kind: PushWriteKind
): Promise<boolean> {
  if (!env.PUSH_QUOTA) return true;
  return env.PUSH_QUOTA.getByName('global').take(kind, await clientBucket(clientOf(request)));
}

const OVER_DAILY_QUOTA: PushResult = {
  ok: false,
  status: 429,
  error: 'limite de hoje atingido; tente amanhã',
};

/**
 * `POST /push/subscribe`: grava (ou atualiza) a assinatura com as UFs que ela
 * acompanha. A lista vem inteira do navegador: ligar mais uma UF reenvia todas.
 * Se o que está gravado já é igual e recente, não escreve de novo: o KV Free tem
 * 1.000 escritas por dia, e a coleta usa ~290 delas.
 */
export async function subscribe(
  request: Request,
  env: PushEnv,
  now: Date = new Date()
): Promise<PushResult> {
  if (!env.HISTORY) return { ok: false, status: 501, error: 'KV indisponível' };
  if (!(await allowed(request, env))) {
    return { ok: false, status: 429, error: 'muitas tentativas; tente em um minuto' };
  }
  let parsed;
  try {
    parsed = pushSubscribeRequestSchema.safeParse(await readJson(request));
  } catch {
    return { ok: false, status: 400, error: 'corpo inválido' };
  }
  if (!parsed.success) return { ok: false, status: 400, error: 'assinatura inválida' };

  const { subscription } = parsed.data;
  const ufs = [...new Set(parsed.data.ufs)].sort();
  const key = await pushKeyFor(subscription.endpoint);

  const current = await env.HISTORY.get(key, { type: 'text' });
  const saved = current === null ? null : pushRecordSchema.safeParse(safeJson(current)).data;
  const same =
    !!saved &&
    saved.subscription.keys.p256dh === subscription.keys.p256dh &&
    saved.subscription.keys.auth === subscription.keys.auth &&
    saved.ufs.join(',') === ufs.join(',');
  const unchanged: PushResult = { ok: true, status: 200, body: { ufs, changed: false } };
  if (same && now.getTime() - Date.parse(saved.updatedAt) < PUSH_RENEW_AFTER_MS) return unchanged;

  if (!(await withinDailyQuota(request, env, current === null ? 'new' : 'change'))) {
    // Era só a renovação do prazo: o que está gravado segue valendo.
    return same ? unchanged : OVER_DAILY_QUOTA;
  }
  const record: PushRecordDTO = { v: 1, subscription, ufs, updatedAt: now.toISOString() };
  await env.HISTORY.put(key, JSON.stringify(record), { expirationTtl: PUSH_TTL_SECONDS });
  return same ? unchanged : { ok: true, status: 201, body: { ufs, changed: true } };
}

/** `POST /push/unsubscribe`: apaga a assinatura do endpoint. */
export async function unsubscribe(request: Request, env: PushEnv): Promise<PushResult> {
  if (!env.HISTORY) return { ok: false, status: 501, error: 'KV indisponível' };
  if (!(await allowed(request, env))) {
    return { ok: false, status: 429, error: 'muitas tentativas; tente em um minuto' };
  }
  let parsed;
  try {
    parsed = pushUnsubscribeRequestSchema.safeParse(await readJson(request));
  } catch {
    return { ok: false, status: 400, error: 'corpo inválido' };
  }
  if (!parsed.success) return { ok: false, status: 400, error: 'endpoint inválido' };
  if (!(await withinDailyQuota(request, env, 'remove'))) return OVER_DAILY_QUOTA;
  await env.HISTORY.delete(await pushKeyFor(parsed.data.endpoint));
  return { ok: true, status: 200, body: { removed: true } };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * `GET /push/key`: a chave pública VAPID que o navegador usa para assinar. A
 * coleta gera o par e guarda no KV; daqui sai só a pública. Sem chave ainda
 * (antes da primeira coleta), 404: o site esconde o botão.
 */
export async function publicKey(env: PushEnv): Promise<PushResult> {
  if (!env.HISTORY) return { ok: false, status: 501, error: 'KV indisponível' };
  const raw = await env.HISTORY.get(PUSH_VAPID_KEY, { cacheTtl: 3600 });
  if (!raw) return { ok: false, status: 404, error: 'chave ainda não gerada' };
  const parsed = vapidKeysSchema.safeParse(safeJson(raw));
  if (!parsed.success) return { ok: false, status: 500, error: 'chave inválida no KV' };
  return { ok: true, status: 200, body: { publicKey: parsed.data.publicKey } };
}
