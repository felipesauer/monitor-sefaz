import {
  COMPACT_HISTORY_STEP_MS,
  decodeKvRound,
  emptyCompactHistory,
  expandCompactHistory,
  historyPeriodSchema,
  KV_ROUND_KEY,
  PERIOD_MS,
  type CompactHistoryDTO,
  type HistoryResponseDTO,
  type KvRoundText,
} from '@monitor-sefaz/contracts';
import { badgeFor, parseBadgePath, renderBadgeSvg, type BadgeRequest } from './badge.js';
import { safeDecode } from './decode.js';
import { dispatchCollect, type DispatchEnv } from './dispatch.js';
import { handleMcp, type McpEnv } from './mcp.js';
import { fetchPdf } from './pdf.js';
import { publicKey, subscribe, unsubscribe, type PushEnv, type PushResult } from './push.js';
import { checkFreshness, type WatchdogEnv } from './watchdog.js';

/** Bindings declarados no wrangler.toml, mais o secret do despachante. */
export interface Env extends DispatchEnv, WatchdogEnv, PushEnv, McpEnv {
  /** KV com a rodada e o histórico. Ausente em dev sem `--kv`. */
  HISTORY?: KVNamespace;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

/**
 * Cache no navegador. O KV só muda quando a coleta do Actions grava (5 em 5
 * min), então 1 minuto nunca serve algo mais velho que a própria cadência.
 * Não evita a execução do Worker: na Cloudflare o Worker roda antes do cache.
 */
const CACHE_TTL_SECONDS = 60;

/**
 * Responde com um corpo JSON que JÁ é texto. As rotas frequentes não fazem
 * `JSON.parse` do conteúdo: no plano Workers Free cada requisição tem 10 ms de
 * CPU, e o parse com validação do histórico (~260 KB) sozinho já passava disso.
 */
function jsonText(body: string, maxAge = CACHE_TTL_SECONDS): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      ...CORS,
    },
  });
}

function error(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

/** Resposta das rotas de push: nunca vai para cache. */
function pushResponse(result: PushResult, cacheControl = 'no-store'): Response {
  const body = result.ok ? result.body : { error: result.error };
  return new Response(JSON.stringify(body), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': result.ok ? cacheControl : 'no-store',
      ...CORS,
    },
  });
}

function noKv(): Response {
  return error('KV indisponível: binding HISTORY não configurado', 501);
}

/**
 * Quanto tempo a rodada lida do KV vale, em segundos. A coleta grava uma
 * rodada a cada 5 minutos, e o navegador já guarda a resposta por
 * `CACHE_TTL_SECONDS`: servir algo de até 1 minuto atrás não muda o que a tela mostra.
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

/** Uma parte da rodada gravada, ou `null` enquanto a coleta não gravou nenhuma. */
async function readPart(
  kv: KVNamespace,
  part: 'status' | 'summary' | 'history'
): Promise<string | null> {
  const round = await readRound(kv);
  return round ? round[part] : null;
}

/**
 * `/status` e `/summary`: a última rodada que a coleta do Actions gravou.
 *
 * O Worker não coleta: uma rodada gasta ~160 ms de CPU, e o plano Free dá
 * 10 ms por requisição. Sem rodada gravada ainda, responde 503 e a SPA cai no
 * JSON estático do Pages.
 */
async function handleLatest(part: 'status' | 'summary', env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  const body = await readPart(env.HISTORY, part);
  if (body === null) return error('ainda não há rodada gravada no KV', 503);
  return jsonText(body);
}

/** `/history`: o blob compacto como está no KV; a SPA valida e expande. */
async function handleHistoryBlob(env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  const raw = await readPart(env.HISTORY, 'history');
  if (raw !== null) return jsonText(raw);
  const empty = emptyCompactHistory(new Date().toISOString(), COMPACT_HISTORY_STEP_MS);
  return jsonText(JSON.stringify(empty));
}

/**
 * `/services/:id/history`: a série de um serviço. É a única rota que ainda faz
 * parse do blob (~260 KB), o que no plano Free pode passar dos 10 ms de CPU. A
 * SPA não a usa mais: expande a série do painel a partir de `/history`, no
 * navegador. Fica para quem consome a API pública. Sem a validação Zod (o blob
 * vem da nossa própria coleta), o custo cai para o do `JSON.parse`. Se o blob
 * estiver ilegível, responde 502.
 */
async function handleServiceHistory(id: string, url: URL, env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  const period = historyPeriodSchema.catch('24h').parse(url.searchParams.get('period'));
  const raw = await readPart(env.HISTORY, 'history');
  if (raw === null) {
    const body: HistoryResponseDTO = { id, period, points: [] };
    return jsonText(JSON.stringify(body));
  }
  try {
    const history = JSON.parse(raw) as CompactHistoryDTO;
    const toMs = Date.parse(history.updatedAt);
    const points = expandCompactHistory(history, id, {
      fromMs: toMs - PERIOD_MS[period],
      toMs,
    });
    const body: HistoryResponseDTO = { id, period, points };
    return jsonText(JSON.stringify(body));
  } catch (err) {
    return error(err instanceof Error ? err.message : 'histórico ilegível', 502);
  }
}

/**
 * Quanto o selo fica guardado no navegador e nos proxies de imagem (o do
 * GitHub, por exemplo). A coleta grava uma rodada a cada 5 minutos: guardar
 * menos que isso só gastaria requisições do plano Free.
 */
export const BADGE_MAX_AGE_SECONDS = 300;

/**
 * `/badge/:uf.svg` e `/badge/:documento/:uf.svg`: o selo SVG da rodada atual.
 * Quem pede é uma tag de imagem: com o KV fora do ar, o selo sai "sem dados" em
 * vez de quebrado, e fica menos tempo guardado, para voltar logo ao normal.
 */
async function handleBadge(request: BadgeRequest, env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  let round: KvRoundText | null = null;
  let maxAge = BADGE_MAX_AGE_SECONDS;
  try {
    round = await readRound(env.HISTORY);
  } catch (err) {
    maxAge = CACHE_TTL_SECONDS;
    console.error(`Selo sem o KV: ${err instanceof Error ? err.message : String(err)}`);
  }
  const { label, state } = badgeFor(request, round);
  return new Response(renderBadgeSvg(label, state), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      ...CORS,
    },
  });
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method === 'OPTIONS' && !pathname.endsWith('/mcp')) {
    return new Response(null, { headers: CORS });
  }

  if (pathname.endsWith('/health')) {
    return jsonText(JSON.stringify({ status: 'ok' }));
  }
  // A gravação sob demanda saiu daqui junto com a coleta: quem grava o KV é
  // o GitHub Actions.
  if (pathname.endsWith('/collect')) {
    return error('a coleta saiu do Worker: o GitHub Actions grava o histórico', 410);
  }
  // Avisos no navegador: só guarda a assinatura; a coleta entrega (push.ts).
  if (pathname.endsWith('/push/key')) {
    if (request.method !== 'GET') return error('use GET', 405);
    return pushResponse(await publicKey(env), 'public, max-age=3600');
  }
  if (pathname.endsWith('/push/subscribe') || pathname.endsWith('/push/unsubscribe')) {
    if (request.method !== 'POST') return error('use POST', 405);
    return pushResponse(
      pathname.endsWith('/subscribe')
        ? await subscribe(request, env)
        : await unsubscribe(request, env)
    );
  }

  // PDF de Nota Técnica para abrir na página (ver pdf.ts).
  if (pathname.endsWith('/pdf')) {
    if (request.method !== 'GET') return error('use GET', 405);
    const pdf = await fetchPdf(url.searchParams.get('url'), CORS);
    return pdf instanceof Response ? pdf : error(pdf.message, pdf.status);
  }

  const badge = parseBadgePath(pathname);
  if (typeof badge === 'string') return error(badge, 404);
  if (badge) return handleBadge(badge, env);

  // Servidor MCP remoto (ChatGPT, conectores do Claude): ver mcp.ts.
  if (pathname.endsWith('/mcp')) {
    const kv = env.HISTORY;
    return handleMcp(request, env, async () => (kv ? readPart(kv, 'status') : null));
  }

  if (pathname.endsWith('/status')) return handleLatest('status', env);
  if (pathname.endsWith('/summary')) return handleLatest('summary', env);

  const single = /\/services\/([^/]+)\/history$/.exec(pathname);
  if (single) {
    const id = safeDecode(single[1]!);
    if (id === null) return error('identificador de serviço inválido', 400);
    return handleServiceHistory(id, url, env);
  }
  if (pathname.endsWith('/history')) return handleHistoryBlob(env);

  // Antes, qualquer outro caminho (raiz, favicon, robôs) caía numa coleta
  // completa. Agora responde 404 sem custo.
  return error('rota não encontrada', 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Sem isto, uma falha (o KV fora do ar, por exemplo) sai como a página de
    // erro da Cloudflare, sem CORS nem JSON, e o site não consegue lê-la.
    try {
      return await route(request, env);
    } catch (err) {
      const { pathname } = new URL(request.url);
      console.error(
        `Falha em ${request.method} ${pathname}: ${err instanceof Error ? err.message : String(err)}`
      );
      return error('falha ao atender o pedido; tente de novo em instantes', 503);
    }
  },

  /**
   * Cron Trigger: despacha a coleta para o GitHub Actions e confere se a
   * última rodada no KV não está velha demais (`watchdog.ts`).
   *
   * No plano Workers Free cada execução agendada tem 10 ms de CPU, e uma rodada
   * de coleta gasta ~160 ms: medido em 72 h, 55% das execuções eram cortadas
   * (`exceededResources`) e o histórico ficava com buracos de horas. A coleta
   * foi para o Actions, que grava a última rodada e o histórico neste KV pela
   * API REST; aqui fica só a chamada que a dispara, com CPU desprezível.
   *
   * A promise é aguardada AQUI, e não passada para `ctx.waitUntil`: no handler
   * `scheduled` o runtime só garante vida ao Worker enquanto a promise
   * RETORNADA pelo handler não resolve.
   */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const result = await dispatchCollect(env);
    if (result.ok) {
      console.log('Coleta despachada para o GitHub Actions.');
    } else {
      console.error(`Despacho da coleta falhou (${result.status ?? 'sem HTTP'}): ${result.detail}`);
    }
    await checkFreshness(env);
  },
};
