/**
 * Avisos no navegador (Web Push), por UF. O navegador assina no serviço de push
 * dele e manda a assinatura ao Worker (`POST /push/subscribe`), com a lista de
 * UFs; a coleta do Actions entrega os avisos. A lista de UFs também fica aqui no
 * `localStorage`, para a página saber o que já está ligado.
 */

const STORAGE_KEY = 'monitor-sefaz:push-ufs';
/** Quando este navegador renovou a assinatura no Worker pela última vez (ms). */
const RENEWED_KEY = 'monitor-sefaz:push-renovado';
const RENEW_EVERY_MS = 24 * 60 * 60_000;

/** O que o site precisa para oferecer avisos. */
export interface PushConfig {
  readonly apiBase: string;
  readonly publicKey: string;
  /** Base do site ("/monitor-sefaz/"), onde fica o sw.js. */
  readonly base: string;
}

/** O Worker respondeu que não tem chave (404) ou não tem onde guardar assinaturas (501). */
const NOT_OFFERED: ReadonlySet<number> = new Set([404, 501]);

/**
 * Monta a configuração. A chave pública vem de `VITE_VAPID_PUBLIC_KEY`, se o
 * site foi publicado com ela; senão, do Worker (`GET /push/key`), que a lê do
 * KV onde a coleta guardou o par. Sem Worker, ou com um Worker que ainda não tem
 * chave, → null: esta instalação não oferece avisos. Lança quando o Worker não
 * responde, que é passageiro e não diz nada sobre o navegador.
 */
export async function loadPushConfig(
  fetchImpl: typeof fetch = fetch,
  env: { apiBase?: string; publicKey?: string; base?: string } = {
    apiBase: import.meta.env.VITE_API_BASE_URL as string | undefined,
    publicKey: import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined,
    base: import.meta.env.BASE_URL as string | undefined,
  }
): Promise<PushConfig | null> {
  const apiBase = env.apiBase?.trim().replace(/\/$/, '');
  if (!apiBase) return null;
  const base = env.base ?? '/';
  const fromEnv = env.publicKey?.trim();
  if (fromEnv) return { apiBase, publicKey: fromEnv, base };
  const res = await fetchImpl(`${apiBase}/push/key`);
  if (NOT_OFFERED.has(res.status)) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { publicKey?: unknown };
  return typeof body.publicKey === 'string' && body.publicKey
    ? { apiBase, publicKey: body.publicKey, base }
    : null;
}

/** O navegador aceita Web Push? (No iPhone, só com o site na Tela de Início.) */
export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** A chave VAPID (base64url) no formato que o `pushManager.subscribe` pede. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function storedUfs(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Evento da janela disparado quando os avisos ligados neste navegador mudam. */
export const PUSH_CHANGE_EVENT = 'monitor-sefaz:avisos';

function storeUfs(ufs: readonly string[]): void {
  if (ufs.length === 0) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, JSON.stringify(ufs));
  window.dispatchEvent(new Event(PUSH_CHANGE_EVENT));
}

/** Grava a lista antes de assinar. Se não der, lança, e nada foi assinado ainda. */
function reserveUfs(ufs: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ufs));
  } catch {
    throw new PushStorageError();
  }
}

/** A lista nova de UFs quando uma é ligada ou desligada, sempre ordenada. */
export function toggleUf(current: readonly string[], uf: string, on: boolean): string[] {
  const set = new Set(current);
  if (on) set.add(uf);
  else set.delete(uf);
  return [...set].sort();
}

async function registration(config: PushConfig): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register(`${config.base}sw.js`, { scope: config.base });
  return navigator.serviceWorker.ready;
}

/** O navegador não deixou guardar a lista de avisos (`localStorage` cheio ou bloqueado). */
export class PushStorageError extends Error {
  constructor() {
    super('este navegador não deixou guardar a escolha. Libere espaço para o site e tente de novo');
  }
}

/** O Worker recusou o pedido por excesso (429); `message` é o motivo que ele deu. */
export class PushLimitError extends Error {}

async function post(
  config: Pick<PushConfig, 'apiBase'>,
  path: string,
  body: unknown
): Promise<void> {
  const res = await fetch(`${config.apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.ok) return;
  if (res.status === 429) {
    const reply = (await res.json().catch(() => null)) as { error?: unknown } | null;
    if (typeof reply?.error === 'string') throw new PushLimitError(reply.error);
  }
  throw new Error(`HTTP ${res.status}`);
}

/** A assinatura que já existe neste navegador, se houver. */
export async function currentSubscription(
  config: Pick<PushConfig, 'base'>
): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration(config.base);
  return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * Liga os avisos de uma UF: pede permissão, assina e grava no Worker a lista
 * inteira de UFs. Devolve a lista nova.
 *
 * A lista vai para o `localStorage` antes da assinatura: sem ela, os avisos chegariam e a
 * página não saberia que estão ligados. Se a assinatura falhar, volta a lista anterior.
 */
export async function enablePush(config: PushConfig, uf: string): Promise<string[]> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('permissão negada');
  const reg = await registration(config);
  const previous = storedUfs();
  const ufs = toggleUf(previous, uf, true);
  reserveUfs(ufs);
  try {
    const subscription =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(config.publicKey),
      }));
    await post(config, '/push/subscribe', { subscription: subscription.toJSON(), ufs });
  } catch (err) {
    storeUfs(previous);
    throw err;
  }
  window.dispatchEvent(new Event(PUSH_CHANGE_EVENT));
  return ufs;
}

/**
 * Desliga os avisos de uma UF. Sem nenhuma UF ligada, cancela a assinatura no
 * navegador mesmo que o Worker recuse ou não responda: dali em diante o serviço de
 * push devolve 410 e a coleta apaga o que ficou gravado. Com outras UFs ligadas, a
 * lista nova depende do Worker, e a falha é lançada.
 */
export async function disablePush(config: PushConfig, uf: string): Promise<string[]> {
  const ufs = toggleUf(storedUfs(), uf, false);
  const subscription = await currentSubscription(config);
  if (subscription) {
    if (ufs.length > 0) {
      await post(config, '/push/subscribe', { subscription: subscription.toJSON(), ufs });
    } else {
      const { endpoint } = subscription;
      await subscription.unsubscribe();
      post(config, '/push/unsubscribe', { endpoint }).catch(() => {});
    }
  }
  storeUfs(ufs);
  return ufs;
}

/**
 * Renova no Worker a assinatura deste navegador, que lá vence em 180 dias: manda de
 * novo a mesma lista, no máximo uma vez por dia. Quem não ligou avisos não gera
 * pedido nenhum. Nunca lança: se falhar, a próxima visita tenta de novo.
 */
export async function renewPush(
  now: number = Date.now(),
  env: { apiBase?: string; base?: string } = {
    apiBase: import.meta.env.VITE_API_BASE_URL as string | undefined,
    base: import.meta.env.BASE_URL as string | undefined,
  }
): Promise<void> {
  try {
    const apiBase = env.apiBase?.trim().replace(/\/$/, '');
    const ufs = storedUfs();
    if (!apiBase || ufs.length === 0 || !pushSupported()) return;
    if (now - Number(localStorage.getItem(RENEWED_KEY) ?? 0) < RENEW_EVERY_MS) return;
    const subscription = await currentSubscription({ base: env.base ?? '/' });
    if (!subscription) return;
    await post({ apiBase }, '/push/subscribe', { subscription: subscription.toJSON(), ufs });
    localStorage.setItem(RENEWED_KEY, String(now));
  } catch {
    // Em silêncio: os avisos seguem ligados com o que já está gravado.
  }
}
