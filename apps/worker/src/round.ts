import { decodeKvRound, KV_ROUND_KEY, type KvRoundText } from '@monitor-sefaz/contracts';

/**
 * Quanto tempo a rodada lida do KV vale, em segundos. A coleta grava uma
 * rodada a cada 5 minutos, e o navegador já guarda a resposta por
 * `CACHE_TTL_SECONDS` (index.ts): servir algo de até 1 minuto atrás não muda o que a tela mostra.
 */
export const ROUND_CACHE_SECONDS = 60;

/** A rodada já separada, por namespace (cada teste tem o seu KV falso). */
const roundCache = new WeakMap<KVNamespace, { readonly at: number; readonly round: KvRoundText }>();

/**
 * A rodada que a coleta do Actions gravou (`KV_ROUND_KEY`), separada com
 * `indexOf`, sem parse.
 *
 * Dois caches, os dois de `ROUND_CACHE_SECONDS`: na memória do isolate, que
 * atende as requisições seguintes da mesma máquina sem ler o KV nem separar o
 * texto de novo, e o `cacheTtl` do próprio KV, que guarda o valor no datacenter e
 * poupa a ida até o armazenamento central quando o isolate é novo. Rodada
 * ausente ou ilegível não fica guardada: a primeira gravação aparece logo.
 */
export async function readRound(
  kv: KVNamespace,
  now: number = Date.now()
): Promise<KvRoundText | null> {
  const cached = roundCache.get(kv);
  if (cached && now - cached.at < ROUND_CACHE_SECONDS * 1000) return cached.round;
  const raw = await kv.get(KV_ROUND_KEY, { type: 'text', cacheTtl: ROUND_CACHE_SECONDS });
  const round = raw === null ? null : decodeKvRound(raw);
  if (round) roundCache.set(kv, { at: now, round });
  else roundCache.delete(kv);
  return round;
}
