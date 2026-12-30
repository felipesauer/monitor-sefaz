import { siteUrlOf, type McpEnv } from './mcp.js';

/** Prazo da busca no site: quem chama a API não espera mais que isto. */
const SITE_TIMEOUT_MS = 10_000;
/** Quanto um arquivo do site vale na memória. A coleta publica a cada 5 minutos. */
const SITE_CACHE_MS = 60_000;

/** Os arquivos publicados no site que a API repassa. */
export type SiteFile = 'incidents.json' | 'news.json' | 'nfse.json' | 'uptime-daily.json';

const cache = new Map<string, { readonly at: number; readonly text: Promise<string> }>();

async function download(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(SITE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/**
 * O texto de um arquivo que a coleta publica no site e que o Worker não guarda no KV,
 * por 1 minuto na memória do isolate. Pedidos juntos usam o mesmo download, e a falha não
 * fica guardada.
 */
export function readSiteFile(
  env: McpEnv,
  file: SiteFile,
  now: number = Date.now()
): Promise<string> {
  const url = new URL(`data/${file}`, `${siteUrlOf(env).replace(/\/+$/, '')}/`).href;
  const cached = cache.get(url);
  if (cached && now - cached.at < SITE_CACHE_MS) return cached.text;
  const entry = { at: now, text: download(url) };
  cache.set(url, entry);
  entry.text.catch(() => {
    if (cache.get(url) === entry) cache.delete(url);
  });
  return entry.text;
}
