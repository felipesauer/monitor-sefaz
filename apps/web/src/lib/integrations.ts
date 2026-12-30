import type { UF } from '@monitor-sefaz/catalog';
import { EMBED_HEIGHT, EMBED_PATH, embedHeight } from './embed.js';
import { feedPath } from './feed.js';
import { DOC_LABEL } from './labels.js';
import { NFSE, pagePath, type Page } from './pages.js';

/**
 * Os trechos que a aba de integrações oferece para copiar. Ficam aqui, fora do
 * componente, para os testes conferirem cada endereço contra o que o site e o
 * Worker de fato servem.
 */

/** Endereço do Worker sem a barra final, ou `null` quando o build não tem API ao vivo. */
export function workerBase(raw: string | undefined): string | null {
  const base = raw?.trim().replace(/\/+$/, '');
  return base ? base : null;
}

/** A escolha da NFS-e Nacional no selo e no quadro. Ela é uma só para o país: o estado não conta. */
export const NFSE_CHOICE = 'NFSe';

/** Selo SVG ao vivo do Worker: da UF (pior estado), de um documento da UF ou da NFS-e. */
export function badgeUrl(api: string, uf: UF, document?: string): string {
  if (document === NFSE_CHOICE) return `${api}/api/v1/badge/nfse.svg`;
  return document
    ? `${api}/api/v1/badge/${document.toLowerCase()}/${uf}.svg`
    : `${api}/api/v1/badge/${uf}.svg`;
}

/** O texto alternativo do selo, o mesmo nome que o selo mostra. */
export function badgeAlt(uf: UF, document?: string): string {
  if (document === NFSE_CHOICE) return 'NFS-e Nacional';
  return document ? `${DOC_LABEL[document] ?? document} ${uf}` : `SEFAZ-${uf}`;
}

/** A página do site para onde o selo leva. */
function badgePage(site: string, uf: UF, document?: string): string {
  const page: Page = document === NFSE_CHOICE ? NFSE : { kind: 'uf', uf };
  return `${site}${pagePath(page)}`;
}

/** Selo em Markdown, já com o link para a página da UF ou da NFS-e. */
export function badgeMarkdown(api: string, site: string, uf: UF, document?: string): string {
  return `[![${badgeAlt(uf, document)}](${badgeUrl(api, uf, document)})](${badgePage(site, uf, document)})`;
}

/** Selo em HTML, para sites e sistemas. */
export function badgeHtml(api: string, site: string, uf: UF, document?: string): string {
  return `<a href="${badgePage(site, uf, document)}"><img src="${badgeUrl(api, uf, document)}" alt="${badgeAlt(uf, document)}"></a>`;
}

/** Endereço do quadro de uma UF, de um documento dela ou da NFS-e, no tema claro ou escuro. */
export function embedUrl(site: string, uf: UF, dark: boolean, document?: string): string {
  const what =
    document === NFSE_CHOICE
      ? 'doc=nfse'
      : `uf=${uf}${document ? `&doc=${document.toLowerCase()}` : ''}`;
  return `${site}${EMBED_PATH}?${what}${dark ? '&tema=escuro' : ''}`;
}

/** O nome do quadro, para o leitor de tela: "Status da SEFAZ-SP". */
export function embedTitle(uf: UF, document?: string): string {
  return `Status da ${document === NFSE_CHOICE ? 'NFS-e Nacional' : `SEFAZ-${uf}`}`;
}

/** A altura do quadro escolhido: a NFS-e tem duas linhas, um documento só, uma. */
export function embedSize(document?: string): number {
  if (!document) return EMBED_HEIGHT;
  return embedHeight(document === NFSE_CHOICE ? 2 : 1);
}

/** O `<iframe>` do quadro, no tamanho em que ele foi desenhado. */
export function embedSnippet(site: string, uf: UF, dark: boolean, document?: string): string {
  return `<iframe src="${embedUrl(site, uf, dark, document)}" width="320" height="${embedSize(document)}" style="border:0" title="${embedTitle(uf, document)}" loading="lazy"></iframe>`;
}

/** RSS das ocorrências: o geral ou o de uma UF. */
export function feedUrl(site: string, uf?: UF): string {
  return `${site}${feedPath(uf)}`;
}

/** Comandos do CLI para a UF escolhida. */
export function cliSnippet(uf: UF): string {
  return [
    `npx @monitor-sefaz/cli status ${uf}`,
    `npx @monitor-sefaz/cli status ${uf} --doc nfe --json`,
    `npx @monitor-sefaz/cli watch ${uf} --until-ok --max-wait 60 && ./emitir-lote.sh`,
  ].join('\n');
}

/** Endereço do servidor MCP remoto (HTTP, sem autenticação). */
export function mcpUrl(api: string): string {
  return `${api}/mcp`;
}

/** Configuração do servidor MCP local, para Claude Desktop, Cursor e afins. */
export const MCP_LOCAL_CONFIG = JSON.stringify(
  { mcpServers: { 'monitor-sefaz': { command: 'npx', args: ['-y', '@monitor-sefaz/mcp'] } } },
  null,
  2
);

/**
 * O .env e o comando para receber os avisos no Teams, no Google Chat e no celular
 * (ntfy) rodando o monitor no próprio servidor. As URLs dos canais ficam só com quem hospeda.
 */
export const SELF_HOST_ALERTS = [
  '# .env ao lado do docker-compose.yml',
  'NOTIFY_TEAMS_WEBHOOK_URL=https://...',
  'NOTIFY_GOOGLE_CHAT_WEBHOOK_URL=https://chat.googleapis.com/v1/spaces/...',
  'NOTIFY_NTFY_URL=https://ntfy.sh/meu-topico',
  '# Opcional: só estes tipos de aviso',
  'NOTIFY_EVENTS=SERVICE_DOWN,SERVICE_RECOVERED,TECHNICAL_NOTE',
  '# Opcional: só as quedas e voltas destas UFs e destes documentos',
  'NOTIFY_UFS=MT,MS',
  'NOTIFY_DOCUMENTS=NFe,CTe',
  '',
  'docker compose up -d',
].join('\n');

/** Os caminhos da API, com o que cada um responde. */
export const API_ROUTES: readonly { path: string; description: string }[] = [
  { path: '/api/v1/status', description: 'O estado atual de todos os serviços' },
  { path: '/api/v1/summary', description: 'O resumo: quantos estão no ar, instáveis e fora' },
  { path: '/api/v1/uptime', description: 'A disponibilidade por mês ou nos últimos dias' },
  { path: '/api/v1/nfse', description: 'O estado da NFS-e Nacional' },
  { path: '/api/v1/history', description: 'O histórico das últimas 72 horas' },
  { path: '/api/v1/services/{id}/history', description: 'A série de um serviço, como NFe:SP' },
  { path: '/api/v1/badge/{uf}.svg', description: 'O selo do estado' },
  { path: '/api/v1/badge/nfse.svg', description: 'O selo da NFS-e Nacional' },
  { path: '/mcp', description: 'O servidor MCP, para assistentes de IA' },
];

/** Os pacotes publicados no npm, com o que cada um faz. */
export const NPM_PACKAGES: readonly { name: string; description: string }[] = [
  { name: '@monitor-sefaz/cli', description: 'Status e vigia da SEFAZ no terminal e em scripts.' },
  {
    name: '@monitor-sefaz/mcp',
    description: 'Servidor MCP para Claude, ChatGPT, Cursor e outros.',
  },
  {
    name: '@monitor-sefaz/catalog',
    description: 'Mapa UF → autorizador, endpoints dos webservices e tabela de cStat.',
  },
  {
    name: '@monitor-sefaz/contracts',
    description: 'Os tipos e schemas dos dados que o site publica.',
  },
  {
    name: '@monitor-sefaz/notifier',
    description: 'Avisos de queda em Slack, Discord, Telegram, Teams, Google Chat, ntfy e webhook.',
  },
  {
    name: '@monitor-sefaz/core',
    description: 'O motor da coleta, para rodar o monitor por conta própria.',
  },
];
