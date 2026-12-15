import {
  PUSH_KEY_PREFIX,
  PUSH_VAPID_KEY,
  vapidKeysSchema,
  pushRecordSchema,
  pushSubscribeRequestSchema,
  pushUnsubscribeRequestSchema,
  type PushRecordDTO,
} from '@monitor-sefaz/contracts';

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
}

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
  const text = await request.text();
  if (text.length > PUSH_MAX_BODY_BYTES) throw new Error('corpo grande demais');
  return JSON.parse(text) as unknown;
}

async function allowed(request: Request, env: PushEnv): Promise<boolean> {
  if (!env.PUSH_LIMITER) return true;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'sem-ip';
  const { success } = await env.PUSH_LIMITER.limit({ key: ip });
  return success;
}

/**
 * `POST /push/subscribe`: grava (ou atualiza) a assinatura com as UFs que ela
 * acompanha. A lista vem inteira do navegador: ligar mais uma UF reenvia todas.
 * Se o que está gravado já é igual, não escreve de novo: o KV Free tem 1.000
 * escritas por dia, e a coleta usa ~290 delas.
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
  if (current !== null) {
    const record = pushRecordSchema.safeParse(safeJson(current));
    if (
      record.success &&
      record.data.subscription.keys.p256dh === subscription.keys.p256dh &&
      record.data.subscription.keys.auth === subscription.keys.auth &&
      record.data.ufs.join(',') === ufs.join(',')
    ) {
      return { ok: true, status: 200, body: { ufs, changed: false } };
    }
  }

  const record: PushRecordDTO = { v: 1, subscription, ufs, updatedAt: now.toISOString() };
  await env.HISTORY.put(key, JSON.stringify(record));
  return { ok: true, status: 201, body: { ufs, changed: true } };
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
  const parsed = vapidKeysSchema.safeParse(JSON.parse(raw) as unknown);
  if (!parsed.success) return { ok: false, status: 500, error: 'chave inválida no KV' };
  return { ok: true, status: 200, body: { publicKey: parsed.data.publicKey } };
}
