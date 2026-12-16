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
 * ~60 KB (bem abaixo dos 10 ms de CPU do plano Free). As ocorrências e as
 * notícias, que o Worker não guarda, vêm do site publicado, guardadas por
 * 1 minuto na memória do isolate. Sem rodada no KV, o status também vem do site.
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
      const raw = await readStatus();
      return raw === null ? site.status() : parseStatus(JSON.parse(raw));
    },
    incidents: () => site.incidents(),
    news: () => site.news(),
  };
}

/** Um site por endereço, para o cache de 1 minuto valer entre requisições. */
const sites = new Map<string, DataSource>();

export function handleMcp(
  request: Request,
  env: McpEnv,
  readStatus: () => Promise<string | null>
): Promise<Response> {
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
