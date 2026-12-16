/**
 * Assinatura HMAC-SHA256 do webhook genérico. Com um segredo compartilhado, quem
 * recebe confere que o evento saiu mesmo do monitor-sefaz e não foi alterado no
 * caminho. Usa só a Web Crypto (`crypto.subtle`), disponível no Node ≥ 20 e nos
 * Cloudflare Workers, então o mesmo código roda no coletor e no Worker.
 *
 * Esquema (igual ao de Stripe/GitHub, no essencial):
 * - `X-Monitor-Sefaz-Timestamp`: segundos Unix do envio.
 * - `X-Monitor-Sefaz-Signature`: `sha256=` + hex do HMAC-SHA256 de
 *   `${timestamp}.${corpo}` com o segredo.
 *
 * O timestamp entra no que é assinado para o receptor recusar reenvios antigos
 * (replay): confira a assinatura E a idade do timestamp.
 */

/** Nome do header com os segundos Unix do envio. */
export const WEBHOOK_TIMESTAMP_HEADER = 'X-Monitor-Sefaz-Timestamp';
/** Nome do header com a assinatura (`sha256=<hex>`). */
export const WEBHOOK_SIGNATURE_HEADER = 'X-Monitor-Sefaz-Signature';
/** Tolerância padrão de idade do timestamp na verificação (segundos). */
export const WEBHOOK_DEFAULT_TOLERANCE_S = 300;

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Calcula a assinatura de um corpo já serializado. `timestamp` em segundos Unix.
 * Devolve o valor do header de assinatura (`sha256=<hex>`).
 */
export async function signWebhookBody(
  secret: string,
  body: string,
  timestamp: number
): Promise<string> {
  return `sha256=${await hmacHex(secret, `${timestamp}.${body}`)}`;
}

/** Headers de assinatura para um envio feito agora (`nowMs` em milissegundos). */
export async function webhookSignatureHeaders(
  secret: string,
  body: string,
  nowMs: number
): Promise<Record<string, string>> {
  const timestamp = Math.floor(nowMs / 1000);
  return {
    [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
    [WEBHOOK_SIGNATURE_HEADER]: await signWebhookBody(secret, body, timestamp),
  };
}

/** Opções da verificação. */
export interface VerifyWebhookOptions {
  /** Idade máxima aceita do timestamp, em segundos (padrão 300). */
  readonly toleranceS?: number;
  /** Relógio injetável, em milissegundos (padrão `Date.now`). */
  readonly now?: () => number;
}

/**
 * Para quem RECEBE o webhook: confere a assinatura e a idade do timestamp.
 * Passe o corpo exatamente como chegou (texto cru, antes de qualquer JSON.parse)
 * e os valores dos dois headers. Devolve `true` só se a assinatura bate e o
 * timestamp está dentro da tolerância.
 */
export async function verifyWebhookSignature(
  secret: string,
  body: string,
  timestampHeader: string | null | undefined,
  signatureHeader: string | null | undefined,
  opts: VerifyWebhookOptions = {}
): Promise<boolean> {
  if (!timestampHeader || !signatureHeader || !/^\d+$/.test(timestampHeader)) {
    return false;
  }
  const timestamp = Number(timestampHeader);
  const nowS = Math.floor((opts.now ?? Date.now)() / 1000);
  const tolerance = opts.toleranceS ?? WEBHOOK_DEFAULT_TOLERANCE_S;
  if (Math.abs(nowS - timestamp) > tolerance) {
    return false;
  }
  const expected = await signWebhookBody(secret, body, timestamp);
  return timingSafeEqual(expected, signatureHeader.trim().toLowerCase());
}

/** Comparação em tempo constante (não vaza onde as strings divergem). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
