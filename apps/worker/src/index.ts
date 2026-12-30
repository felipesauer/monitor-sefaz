import {
  expandCompactHistory,
  findUnusedFilter,
  historyPeriodSchema,
  INCIDENT_ARCHIVE_RETENTION_DAYS,
  lastDaysPeriod,
  monthPeriod,
  normalizeServiceId,
  PERIOD_MS,
  UPTIME_DAILY_RETENTION_DAYS,
  uptimeDay,
  uptimePeriod,
  type CompactHistoryDTO,
  type FilterName,
  type HistoryResponseDTO,
  type IncidentArchiveDTO,
  type KvRoundText,
  type NewsFileDTO,
  type StatusSnapshotDTO,
  type UptimeDailyDTO,
} from '@monitor-sefaz/contracts';
import {
  BADGE_MAX_AGE_SECONDS,
  badgeFor,
  isNfseBadgePath,
  nfseBadgeFor,
  parseBadgePath,
  renderBadgeSvg,
  type BadgeRequest,
  type BadgeState,
} from './badge.js';
import { safeDecode } from './decode.js';
import { dispatchCollect, type DispatchEnv } from './dispatch.js';
import { handleMcp, type McpEnv } from './mcp.js';
import { fetchPdf } from './pdf.js';
import {
  clientOf,
  publicKey,
  subscribe,
  unsubscribe,
  type PushEnv,
  type PushResult,
} from './push.js';
import { readRound } from './round.js';
import { isFiltering, matchesService, parseServiceFilter } from './serviceFilter.js';
import { readSiteFile, type SiteFile } from './siteFiles.js';
import { checkFreshness, type WatchdogEnv } from './watchdog.js';

/** O runtime procura a classe do Durable Object nas exportações do Worker. */
export { PushQuota } from './pushQuota.js';

/** Bindings declarados no wrangler.toml, mais o secret do despachante. */
export interface Env extends DispatchEnv, WatchdogEnv, PushEnv, McpEnv {
  /** KV com a rodada e o histórico. Ausente em dev sem `--kv`. */
  HISTORY?: KVNamespace;
  /** Limite por IP do `/pdf` (`[[ratelimits]]` no wrangler.toml). Ausente em dev e nos testes. */
  PDF_LIMITER?: RateLimit;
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

/** Enquanto a coleta não gravou nenhuma rodada. */
const NO_ROUND = 'ainda não há rodada gravada no KV';

/**
 * A recusa de um filtro com outro nome ou que a rota não tem; `null` se está tudo certo. Aqui
 * só há produção: `env=production`, que o self-host aceita, passa.
 */
function refuseFilter({ searchParams }: URL, accepted: readonly FilterName[]): Response | null {
  const names = [...searchParams]
    .filter(([name, value]) => !(name === 'env' && value === 'production'))
    .map(([name]) => name);
  const unused = findUnusedFilter(names, accepted);
  return unused && error(unused.message, 400);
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
 * `/status`, `/summary` e `/history`: a última rodada que a coleta do Actions gravou,
 * como está no KV. O histórico vai no formato compacto, e a SPA o valida e expande.
 *
 * O Worker não coleta: uma rodada gasta ~160 ms de CPU, e o plano Free dá
 * 10 ms por requisição. Sem rodada gravada ainda, responde 503 e a SPA cai no
 * JSON estático do Pages.
 */
async function handleLatest(part: 'status' | 'summary' | 'history', env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  const body = await readPart(env.HISTORY, part);
  if (body === null) return error(NO_ROUND, 503);
  return jsonText(body);
}

/**
 * `/status?uf=&document=`: só os serviços pedidos. O `JSON.parse` do snapshot (~60 KB) é o
 * mesmo do selo e do `/mcp`, e cabe com folga nos 10 ms de CPU do plano Free.
 */
async function handleStatus(url: URL, env: Env): Promise<Response> {
  const filter = parseServiceFilter(url.searchParams);
  if (typeof filter === 'string') return error(filter, 400);
  if (!isFiltering(filter)) return handleLatest('status', env);
  if (!env.HISTORY) return noKv();
  const body = await readPart(env.HISTORY, 'status');
  if (body === null) return error(NO_ROUND, 503);
  const snapshot = JSON.parse(body) as StatusSnapshotDTO;
  const services = snapshot.services.filter((s) => matchesService(s.id, filter));
  return jsonText(JSON.stringify({ ...snapshot, services }));
}

/** O arquivo do site, passado por `pick` quando há filtro; sem ele, sai como foi publicado. */
async function siteJson(
  env: Env,
  file: SiteFile,
  pick: ((text: string) => string) | null
): Promise<Response> {
  try {
    const text = await readSiteFile(env, file);
    return jsonText(pick ? pick(text) : text);
  } catch (err) {
    return siteFileError(file, err);
  }
}

function siteFileError(file: SiteFile, err: unknown): Response {
  console.error(`${file} do site: ${err instanceof Error ? err.message : String(err)}`);
  return error(`não deu para ler o ${file} do site; tente de novo em instantes`, 502);
}

/** Os dias de `?days=`, `null` sem ele, ou a mensagem de erro. */
function parseDays(params: URLSearchParams, max: number): number | null | string {
  const asked = params.getAll('days');
  if (asked.length === 0) return null;
  const days = asked.length === 1 && /^\d{1,3}$/.test(asked[0]!) ? Number(asked[0]) : 0;
  return days >= 1 && days <= max ? days : `days inválido: use um número inteiro de 1 a ${max}`;
}

/**
 * `/incidents`: as ocorrências de até 90 dias, com os filtros do `/status` e `?days=`, que
 * deixa as que tocam os últimos dias: a que começou antes e acabou no período entra inteira.
 */
async function handleIncidents(url: URL, env: Env): Promise<Response> {
  const filter = parseServiceFilter(url.searchParams);
  if (typeof filter === 'string') return error(filter, 400);
  const days = parseDays(url.searchParams, INCIDENT_ARCHIVE_RETENTION_DAYS);
  if (typeof days === 'string') return error(days, 400);
  if (!isFiltering(filter) && days === null) return siteJson(env, 'incidents.json', null);
  const from = days === null ? 0 : Date.now() - days * 86_400_000;
  return siteJson(env, 'incidents.json', (text) => {
    const archive = JSON.parse(text) as IncidentArchiveDTO;
    const runs = archive.runs.filter(
      (run) => matchesService(run.id, filter) && (run.end === null || Date.parse(run.end) >= from)
    );
    const readSince = Object.fromEntries(
      Object.entries(archive.readSince ?? {}).filter(([id]) => matchesService(id, filter))
    );
    return JSON.stringify({ ...archive, runs, ...(archive.readSince ? { readSince } : {}) });
  });
}

/**
 * `/uptime`: a disponibilidade de cada serviço em `?month=AAAA-MM` ou nos últimos `?days=`; sem
 * nenhum dos dois, no mês em andamento. É a mesma conta do relatório do site.
 */
async function handleUptime(url: URL, env: Env): Promise<Response> {
  const filter = parseServiceFilter(url.searchParams);
  if (typeof filter === 'string') return error(filter, 400);
  const days = parseDays(url.searchParams, UPTIME_DAILY_RETENTION_DAYS);
  if (typeof days === 'string') return error(days, 400);
  const months = url.searchParams.getAll('month');
  if (months.length > 0 && days !== null) return error('use month ou days, não os dois', 400);
  if (months.length > 1 || (months.length === 1 && !/^\d{4}-(0[1-9]|1[0-2])$/.test(months[0]!))) {
    return error('month inválido: use um mês só, no formato AAAA-MM, como 2026-12', 400);
  }
  let daily: UptimeDailyDTO;
  try {
    daily = JSON.parse(await readSiteFile(env, 'uptime-daily.json')) as UptimeDailyDTO;
  } catch (err) {
    return siteFileError('uptime-daily.json', err);
  }
  const today = uptimeDay(Date.now());
  const period =
    days === null
      ? monthPeriod(months[0] ?? today.slice(0, 7), today)
      : lastDaysPeriod(days, today);
  const body = uptimePeriod(daily, period, (id) => matchesService(id, filter));
  if (body) return jsonText(JSON.stringify(body));
  const known = Object.keys(daily.days).sort();
  return error(
    `sem medida de ${period.from} a ${period.to}` +
      (known.length ? `: o monitor guarda de ${known[0]} a ${known.at(-1)}` : ''),
    404
  );
}

/**
 * `/news`: as publicações oficiais. Elas são nacionais: só o documento filtra. Com vários,
 * vale a publicação que trata de pelo menos um deles.
 */
async function handleNews(url: URL, env: Env): Promise<Response> {
  if (url.searchParams.has('uf')) return error('as notícias são nacionais: não há filtro uf', 400);
  const refused = refuseFilter(url, ['document']);
  if (refused) return refused;
  const filter = parseServiceFilter(url.searchParams);
  if (typeof filter === 'string') return error(filter, 400);
  if (!isFiltering(filter)) return siteJson(env, 'news.json', null);
  return siteJson(env, 'news.json', (text) => {
    const file = JSON.parse(text) as NewsFileDTO;
    const items = file.items.filter((item) =>
      item.documents.some((document) => filter.documents.includes(document))
    );
    return JSON.stringify({ ...file, items });
  });
}

/** `/nfse`: as APIs da NFS-e Nacional, como a coleta as publica. Ela é uma só para o país. */
async function handleNfse(url: URL, env: Env): Promise<Response> {
  const filter = ['uf', 'document'].find((name) => url.searchParams.has(name));
  if (filter) return error(`a NFS-e Nacional é uma só para o país: não há filtro ${filter}`, 400);
  return refuseFilter(url, []) ?? siteJson(env, 'nfse.json', null);
}

/**
 * `/services/:id/history`: a série de um serviço. É a única rota que ainda faz
 * parse do blob (~260 KB), o que no plano Free pode passar dos 10 ms de CPU. A
 * SPA não a usa mais: expande a série do painel a partir de `/history`, no
 * navegador. Fica para quem consome a API pública, e segue o que o `openapi.json`
 * diz. Sem a validação Zod (o blob vem da nossa própria coleta), o custo cai para o do
 * `JSON.parse`. Se o blob estiver ilegível, responde 502.
 */
async function handleServiceHistory(rawId: string, url: URL, env: Env): Promise<Response> {
  if (!env.HISTORY) return noKv();
  const id = normalizeServiceId(rawId);
  const asked = historyPeriodSchema
    .default('24h')
    .safeParse(url.searchParams.get('period') ?? undefined);
  if (!asked.success) {
    return error(`period inválido: use ${historyPeriodSchema.options.join(', ')}`, 400);
  }
  const period = asked.data;
  const raw = await readPart(env.HISTORY, 'history');
  if (raw === null) return error(NO_ROUND, 503);
  try {
    const history = JSON.parse(raw) as CompactHistoryDTO;
    if (!Object.hasOwn(history.segments, id)) return error(`serviço sem histórico: ${id}`, 404);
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
  return badgeResponse(label, state, maxAge);
}

/** `/badge/nfse.svg`: o selo da NFS-e Nacional, com a medição que a coleta publica no site. */
async function handleNfseBadge(env: Env): Promise<Response> {
  try {
    const { label, state } = nfseBadgeFor(await readSiteFile(env, 'nfse.json'));
    return badgeResponse(label, state, BADGE_MAX_AGE_SECONDS);
  } catch (err) {
    console.error(`Selo sem o nfse.json: ${err instanceof Error ? err.message : String(err)}`);
    const { label, state } = nfseBadgeFor(null);
    return badgeResponse(label, state, CACHE_TTL_SECONDS);
  }
}

function badgeResponse(label: string, state: BadgeState, maxAge: number): Response {
  return new Response(renderBadgeSvg(label, state), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      ...CORS,
    },
  });
}

/** As rotas que só leem. As de aviso, o PDF e o MCP conferem o método por conta própria. */
const READ_ROUTE = /\/(health|status|summary|incidents|uptime|news|nfse|history)$|\.svg$/;

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // Alguns clientes HTTP põem uma barra no final do endereço.
  const pathname = url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname;

  if (request.method === 'OPTIONS' && !pathname.endsWith('/mcp')) {
    return new Response(null, { headers: CORS });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD' && READ_ROUTE.test(pathname)) {
    return error('use GET', 405);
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
    const limited = await env.PDF_LIMITER?.limit({ key: clientOf(request) });
    if (limited?.success === false) return error('muitos pedidos; tente em um minuto', 429);
    const pdf = await fetchPdf(url.searchParams.get('url'), CORS);
    return pdf instanceof Response ? pdf : error(pdf.message, pdf.status);
  }

  if (isNfseBadgePath(pathname)) return handleNfseBadge(env);
  const badge = parseBadgePath(pathname);
  if (typeof badge === 'string') return error(badge, 404);
  if (badge) return handleBadge(badge, env);

  // Servidor MCP remoto (ChatGPT, conectores do Claude): ver mcp.ts.
  if (pathname.endsWith('/mcp')) {
    const kv = env.HISTORY;
    return handleMcp(request, env, async () => (kv ? readPart(kv, 'status') : null));
  }

  if (pathname.endsWith('/status')) {
    return refuseFilter(url, ['uf', 'document']) ?? handleStatus(url, env);
  }
  if (pathname.endsWith('/summary')) return refuseFilter(url, []) ?? handleLatest('summary', env);
  if (pathname.endsWith('/incidents')) {
    return refuseFilter(url, ['uf', 'document', 'days']) ?? handleIncidents(url, env);
  }
  if (pathname.endsWith('/uptime')) {
    return refuseFilter(url, ['uf', 'document', 'month', 'days']) ?? handleUptime(url, env);
  }
  if (pathname.endsWith('/news')) return handleNews(url, env);
  if (pathname.endsWith('/nfse')) return handleNfse(url, env);

  const single = /\/services\/([^/]+)\/history$/.exec(pathname);
  if (single) {
    const id = safeDecode(single[1]!);
    if (id === null) return error('identificador de serviço inválido', 400);
    return refuseFilter(url, ['period']) ?? handleServiceHistory(id, url, env);
  }
  if (pathname.endsWith('/history')) return refuseFilter(url, []) ?? handleLatest('history', env);

  // Antes, qualquer outro caminho (raiz, favicon, robôs) caía numa coleta
  // completa. Agora responde 404 sem custo.
  return error('rota não encontrada', 404);
}

/** Pede a coleta ao GitHub Actions e registra o resultado. */
async function requestCollection(env: Env): Promise<void> {
  const result = await dispatchCollect(env);
  if (result.ok) {
    console.log('Coleta despachada para o GitHub Actions.');
  } else {
    console.error(`Despacho da coleta falhou (${result.status ?? 'sem HTTP'}): ${result.detail}`);
  }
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
   * As duas correm juntas: um GitHub lento ou fora do ar não atrasa nem impede o
   * aviso de coleta parada. Nenhuma lança.
   *
   * As promises são aguardadas AQUI, e não passadas para `ctx.waitUntil`: no
   * handler `scheduled` o runtime só garante vida ao Worker enquanto a promise
   * RETORNADA pelo handler não resolve.
   */
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    await Promise.all([requestCollection(env), checkFreshness(env, event.scheduledTime)]);
  },
};
