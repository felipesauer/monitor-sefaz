import type { FetchResponse } from './Channel.js';

/** Espera, em ms, de um `Retry-After` em segundos ou em data HTTP. */
function parseHeader(value: string | null | undefined): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d+(\.\d+)?$/.test(raw)) return Number(raw) * 1000;
  const at = Date.parse(raw);
  return Number.isNaN(at) ? null : at - Date.now();
}

/** O Discord manda `retry_after` no corpo; o Telegram, dentro de `parameters`. */
function parseBody(text: string): number | null {
  try {
    const body = JSON.parse(text) as {
      retry_after?: unknown;
      parameters?: { retry_after?: unknown };
    } | null;
    const seconds = body?.retry_after ?? body?.parameters?.retry_after;
    return typeof seconds === 'number' ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

/** Quanto o canal pediu para esperar num 429, em ms; `null` se não disse. */
export async function retryAfterMs(res: FetchResponse): Promise<number | null> {
  const fromHeader = parseHeader(res.headers?.get('Retry-After'));
  const wait = fromHeader ?? parseBody((await res.text?.().catch(() => '')) ?? '');
  return wait === null ? null : Math.max(0, Math.ceil(wait));
}
