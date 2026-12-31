import {
  createMcpServer,
  handleMcpHttp,
  parseStatus,
  siteDataSource,
  type DataSource,
  type McpServer,
} from '@monitor-sefaz/mcp';

/**
 * `/mcp`: o servidor MCP do Monitor SEFAZ para assistentes que só aceitam
 * servidor remoto (o ChatGPT, os conectores do Claude na web). As ferramentas
 * são as do pacote `@monitor-sefaz/mcp`; aqui fica só de onde vêm os dados.
 *
 * O status sai da rodada do KV, a mesma de `/status`, com um `JSON.parse` de
 * ~60 KB (bem abaixo dos 10 ms de CPU do plano Free). As ocorrências, as
 * notícias e a disponibilidade, que o Worker não guarda, vêm do site publicado, guardadas por
 * 1 minuto na memória do isolate. Sem rodada no KV, ou com o KV
 * fora do ar, o status também vem do site.
 */
export interface McpEnv {
  /** Repositório `dono/nome`, para montar o endereço do site no GitHub Pages. */
  GITHUB_REPOSITORY?: string;
  /** Endereço do site, quando não é o Pages do repositório. */
  SITE_URL?: string;
}

export function siteUrlOf(env: McpEnv): string {
  if (env.SITE_URL) return env.SITE_URL;
  const [owner, repo] = (env.GITHUB_REPOSITORY ?? 'felipesauer/monitor-sefaz').split('/');
  return `https://${owner}.github.io/${repo}/`;
}

/** Os dados do MCP no Worker: status do KV, o resto do site. */
export function workerDataSource(
  site: DataSource,
  readStatus: () => Promise<string | null>
): DataSource {
  return {
    siteUrl: site.siteUrl,
    async status() {
      try {
        const raw = await readStatus();
        if (raw !== null) return parseStatus(JSON.parse(raw));
      } catch (err) {
        console.error('MCP: a rodada do KV não pôde ser lida; o status vem do site', err);
      }
      return site.status();
    },
    incidents: () => site.incidents(),
    news: () => site.news(),
    uptimeDaily: () => site.uptimeDaily(),
    monthlyReports: () => site.monthlyReports(),
    maintenance: () => site.maintenance(),
    nfse: () => site.nfse(),
    nfseMunicipalities: () => site.nfseMunicipalities(),
  };
}

/**
 * Quem abre o `/mcp` no navegador recebia um 405 sem explicação: o endereço é para
 * cadastrar num assistente, que fala por POST. O GET de um navegador (pede HTML e
 * não o stream SSE do MCP) vai para a seção "Assistentes de IA" da aba
 * Integrações, que mostra como conectar. Os clientes MCP seguem com o 405 que a
 * especificação pede para um servidor sem SSE.
 */
export function browserRedirect(request: Request, env: McpEnv): Response | null {
  if (request.method !== 'GET') return null;
  const accept = request.headers.get('accept') ?? '';
  if (!accept.includes('text/html') || accept.includes('text/event-stream')) return null;
  const site = siteUrlOf(env);
  const base = site.endsWith('/') ? site : `${site}/`;
  return new Response(null, {
    status: 302,
    headers: { location: `${base}integracoes/#ia`, 'cache-control': 'no-store' },
  });
}

/** Um site por endereço, para o cache de 1 minuto valer entre requisições. */
const sites = new Map<string, DataSource>();

export function handleMcp(
  request: Request,
  env: McpEnv,
  readStatus: () => Promise<string | null>
): Promise<Response> {
  const redirect = browserRedirect(request, env);
  if (redirect) return Promise.resolve(redirect);
  const url = siteUrlOf(env);
  let site = sites.get(url);
  if (!site) {
    site = siteDataSource(url);
    sites.set(url, site);
  }
  const server: McpServer = createMcpServer({
    data: workerDataSource(site, readStatus),
    version: 'worker',
  });
  return handleMcpHttp(request, server);
}
