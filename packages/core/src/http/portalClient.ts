import type { ClientRequestArgs } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { AxiosInstance } from 'axios';
import { HttpCookieAgent, HttpsCookieAgent } from 'http-cookie-agent/http';
import { CookieJar } from 'tough-cookie';
import { createHttpClient } from './httpClient.js';
import { trustedRootCertificates } from './trustedRoots.js';

/**
 * Diz quem está consultando e onde falar com o projeto. As fontes novas usam este,
 * para o dono do portal poder identificar o tráfego e pedir uma mudança.
 */
export const PROJECT_USER_AGENT = 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

/**
 * Prazo só para abrir a conexão TCP. Uma que funciona abre em menos de 1 s, também do
 * runner do Actions, nos EUA; a de um host sem rota nunca abre, e esperava o prazo
 * inteiro da página (20 s) em cada tentativa. Cobre a repetição do pacote de abertura,
 * que o Linux manda depois de 1 s e de 3 s.
 */
export const CONNECT_TIMEOUT_MS = 5_000;

/** Fecha a conexão que não abriu no prazo. A que abriu segue só com o prazo da resposta. */
function limitConnect(
  socket: Duplex | null | undefined,
  host: string | null | undefined,
  timeoutMs: number
): void {
  const connection = socket as Socket | null | undefined;
  if (!connection?.connecting) return;
  const timer = setTimeout(() => {
    const error = new Error(`sem conexão com ${host ?? 'o servidor'} em ${timeoutMs} ms`);
    connection.destroy(Object.assign(error, { code: 'ETIMEDOUT' }));
  }, timeoutMs);
  const clear = () => clearTimeout(timer);
  connection.once('connect', clear).once('close', clear);
}

type OnConnection = (err: Error | null, stream: Duplex) => void;

class PortalHttpAgent extends HttpCookieAgent {
  public connectTimeoutMs = CONNECT_TIMEOUT_MS;

  public override createConnection(options: ClientRequestArgs, callback?: OnConnection) {
    const socket = super.createConnection(options, callback);
    limitConnect(socket, options.host, this.connectTimeoutMs);
    return socket;
  }
}

class PortalHttpsAgent extends HttpsCookieAgent {
  public connectTimeoutMs = CONNECT_TIMEOUT_MS;

  public override createConnection(options: ClientRequestArgs, callback?: OnConnection) {
    const socket = super.createConnection(options, callback);
    limitConnect(socket, options.host, this.connectTimeoutMs);
    return socket;
  }
}

/**
 * Cliente HTTP para os portais da SEFAZ (Receita, SVRS) em Node: cookie jar e
 * conexão reaproveitada.
 *
 * O cookie jar é exigido pelo esquema ASP.NET `AspxAutoDetectCookieSupport`,
 * sem ele a página entra em loop de redirect. Antes ele vinha do
 * `axios-cookiejar-support`, que cria um agente HTTP NOVO a cada requisição:
 * nenhuma conexão era reaproveitada, e cada busca pagava DNS, TCP e TLS de novo.
 * Aqui o agente é um só por cliente, com `keepAlive`, então a segunda
 * requisição ao mesmo host já chega pela conexão aberta (ADR-23).
 *
 * O agente HTTPS confia nas CAs do Node mais nas raízes públicas que ele ainda
 * não traz (`trustedRootCertificates`): o portal da NF-e passou a usar a ISRG
 * Root YR.
 *
 * O prazo de abrir a conexão (`connectTimeoutMs`) é à parte do da resposta: um portal
 * lento tem o `timeoutMs` inteiro, e um host sem rota não prende a rodada. A resposta
 * inteira tem o dobro do `timeoutMs` (`createHttpClient`).
 */
export function createPortalClient(
  timeoutMs: number,
  userAgent = BROWSER_UA,
  connectTimeoutMs = CONNECT_TIMEOUT_MS
): AxiosInstance {
  const jar = new CookieJar();
  const httpAgent = new PortalHttpAgent({ cookies: { jar }, keepAlive: true });
  const httpsAgent = new PortalHttpsAgent({
    cookies: { jar },
    keepAlive: true,
    ca: trustedRootCertificates(),
  });
  httpAgent.connectTimeoutMs = connectTimeoutMs;
  httpsAgent.connectTimeoutMs = connectTimeoutMs;
  return createHttpClient({
    httpAgent,
    httpsAgent,
    timeout: timeoutMs,
    maxRedirects: 15,
    responseType: 'arraybuffer', // as páginas são latin-1; quem lê decodifica
    headers: {
      'User-Agent': userAgent,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    },
    validateStatus: () => true,
  });
}

/**
 * Abre a conexão com o host (e acerta o cookie do portal) com um `HEAD` leve,
 * para a requisição seguinte medir só o tempo de resposta da fonte, e não o de
 * abrir a conexão a partir do runner (que fica fora do Brasil). Uma falha aqui
 * não importa: a busca de verdade vem depois e trata os próprios erros.
 */
export async function warmUpConnection(client: AxiosInstance, url: string): Promise<void> {
  try {
    await client.head(url, { responseType: 'text' });
  } catch {
    // aquecimento é só uma tentativa
  }
}
