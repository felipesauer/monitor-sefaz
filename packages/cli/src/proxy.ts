/** As variáveis que dizem o proxy, por protocolo do endereço que se quer ler. */
const PROXY_VARS: Record<string, readonly string[]> = {
  'https:': ['HTTPS_PROXY', 'https_proxy'],
  'http:': ['HTTP_PROXY', 'http_proxy'],
};
const LOCAL = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])(?::\d+)?$/;

/** O `fetch` deste Node sabe usar o proxy do ambiente? Desde o 22.21 e o 24.0. */
function supportsEnvProxy(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return major >= 24 || (major === 22 && minor >= 21);
}

/**
 * O que dizer do proxy quando a conexão falha; vazio quando ele não vem ao caso. O
 * `fetch` do Node ignora `HTTPS_PROXY` sem `NODE_USE_ENV_PROXY=1`, enquanto o npm o usa:
 * o `npx` instala e a leitura falha. O endereço do proxy não aparece, porque pode ter
 * senha.
 */
export function proxyHint(
  url: URL,
  env: Record<string, string | undefined> = globalThis.process?.env ?? {},
  version: string = globalThis.process?.versions?.node ?? ''
): string {
  const name = PROXY_VARS[url.protocol]?.find((v) => env[v]);
  if (!name || LOCAL.test(url.host)) return '';
  if (!supportsEnvProxy(version)) {
    return `. Há um proxy em ${name}, e este Node (${version}) não passa por ele: use o Node 24, ou o 22.21 ou mais novo, com NODE_USE_ENV_PROXY=1`;
  }
  if (env.NODE_USE_ENV_PROXY !== '1') {
    return `. Há um proxy em ${name}, e o Node só passa por ele com NODE_USE_ENV_PROXY=1`;
  }
  return `. A leitura passa pelo proxy de ${name}: confira o endereço dele e se ele libera o site`;
}

/**
 * O motivo da falha de conexão, em poucas palavras. O proxy que recusa o site dá um
 * DOMException de `code` 0, e o que ele respondeu vem um nível abaixo.
 */
export function failureReason(cause: Error): string {
  const { code } = cause as { code?: unknown };
  if (typeof code === 'string') return code;
  return cause.cause instanceof Error ? cause.cause.message : cause.message;
}
