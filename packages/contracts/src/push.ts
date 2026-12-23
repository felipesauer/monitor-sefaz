import { z } from 'zod';

/**
 * Avisos no navegador (Web Push), por UF, da NFS-e Nacional e de Nota Técnica nova.
 *
 * O navegador assina no serviço de push dele (Google, Mozilla, Apple, Microsoft)
 * e manda a assinatura ao Worker, que a guarda no KV numa chave por assinatura.
 * A coleta do Actions, quando um serviço muda de estado, lê as assinaturas e
 * entrega o aviso a quem acompanha aquela UF. O Worker só guarda: cifrar e
 * assinar cada aviso não cabe nos 10 ms de CPU do plano Free.
 */

/** As 27 UFs que o painel acompanha, para validar o que o navegador manda. */
export const PUSH_UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const;

/**
 * O que uma assinatura pode acompanhar: as 27 UFs, a NFS-e Nacional (`NFSE`),
 * que não é de UF nenhuma, as Notas Técnicas novas (`NT`), as falhas do BP-e em
 * qualquer UF (`BPE`) e as Notas Técnicas só do BP-e (`BPE_NT`).
 */
export const PUSH_TOPICS = [...PUSH_UFS, 'NFSE', 'NT', 'BPE', 'BPE_NT'] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];

/** Prefixo das chaves de assinatura no KV: `push:sub:<sha-256 do endpoint>`. */
export const PUSH_KEY_PREFIX = 'push:sub:';

/**
 * Hosts dos serviços de push dos navegadores. O Worker recusa qualquer outro
 * endpoint: sem isso, a coleta faria POST para qualquer URL que alguém
 * cadastrasse.
 */
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
] as const;

/** O endpoint é https e de um serviço de push conhecido? */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  // Sem `URL` aqui (o pacote não carrega os tipos do DOM nem do Node): https,
  // um host só de letras, dígitos, ponto e hífen, e logo em seguida o caminho.
  // Usuário, senha e porta ficam de fora porque `@` e `:` não casam.
  const host = /^https:\/\/([a-z0-9.-]+)\//i.exec(endpoint)?.[1]?.toLowerCase();
  if (!host) return false;
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * As chaves da assinatura, no base64url sem `=` que o navegador entrega. `p256dh`
 * é um ponto P-256 sem compressão: 65 bytes, o primeiro sempre 0x04 (daí o `B` e
 * a letra de A a P). `auth` são 16 bytes. Fora disso não há como cifrar o aviso.
 */
const P256DH_KEY = /^B[A-P][\w-]{85}$/;
const AUTH_KEY = /^[\w-]{22}$/;

/** A assinatura como o navegador entrega (`PushSubscription.toJSON()`). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(1024).refine(isAllowedPushEndpoint, 'endpoint de push desconhecido'),
  keys: z.object({
    p256dh: z.string().regex(P256DH_KEY, 'chave p256dh inválida'),
    auth: z.string().regex(AUTH_KEY, 'chave auth inválida'),
  }),
});
export type PushSubscriptionDTO = z.infer<typeof pushSubscriptionSchema>;

const pushTopicSchema = z.enum(PUSH_TOPICS);

/**
 * Corpo de `POST /push/subscribe`: a assinatura e o que ela acompanha. O campo
 * segue com o nome `ufs`, das assinaturas antigas, e aceita também os outros assuntos de `PUSH_TOPICS`.
 */
export const pushSubscribeRequestSchema = z.object({
  subscription: pushSubscriptionSchema,
  ufs: z.array(pushTopicSchema).min(1).max(PUSH_TOPICS.length),
});
export type PushSubscribeRequestDTO = z.infer<typeof pushSubscribeRequestSchema>;

/** Corpo de `POST /push/unsubscribe`. */
export const pushUnsubscribeRequestSchema = z.object({
  endpoint: z.string().max(1024),
});

/** O que fica no KV, por assinatura. */
export const pushRecordSchema = z.object({
  v: z.literal(1),
  subscription: pushSubscriptionSchema,
  ufs: z.array(pushTopicSchema).min(1),
  updatedAt: z.string(),
});
export type PushRecordDTO = z.infer<typeof pushRecordSchema>;

/** O aviso que a coleta manda e o service worker do site mostra. */
export const pushMessageSchema = z.object({
  title: z.string(),
  body: z.string(),
  /** Caminho relativo à raiz do site (ex.: `sefaz-mt/`), aberto no clique. */
  path: z.string(),
  /** Agrupa avisos da mesma UF: o mais novo substitui o anterior. */
  tag: z.string(),
});
export type PushMessageDTO = z.infer<typeof pushMessageSchema>;

/**
 * Onde ficam as chaves VAPID no KV. A coleta gera o par na primeira vez e
 * guarda aqui; o Worker só entrega a pública (`GET /push/key`). Variáveis
 * `VAPID_*` no ambiente, se existirem, continuam valendo antes desta chave.
 */
export const PUSH_VAPID_KEY = 'push:vapid';

/** O par de chaves VAPID, em base64url (o formato do `web-push`). */
export const vapidKeysSchema = z.object({
  v: z.literal(1),
  publicKey: z.string().min(1),
  privateKey: z.string().min(1),
  createdAt: z.string(),
});
export type VapidKeysDTO = z.infer<typeof vapidKeysSchema>;
