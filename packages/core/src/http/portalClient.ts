import axios, { type AxiosInstance } from 'axios';
import { HttpCookieAgent, HttpsCookieAgent } from 'http-cookie-agent/http';
import { CookieJar } from 'tough-cookie';
import { trustedRootCertificates } from './trustedRoots.js';

/**
 * Diz quem está consultando e onde falar com o projeto. As fontes novas usam este,
 * para o dono do portal poder identificar o tráfego e pedir uma mudança.
 */
export const PROJECT_USER_AGENT = 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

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
 */
export function createPortalClient(timeoutMs: number, userAgent = BROWSER_UA): AxiosInstance {
  const jar = new CookieJar();
  return axios.create({
    httpAgent: new HttpCookieAgent({ cookies: { jar }, keepAlive: true }),
    httpsAgent: new HttpsCookieAgent({
      cookies: { jar },
      keepAlive: true,
      ca: trustedRootCertificates(),
    }),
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
