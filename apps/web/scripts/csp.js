import { createHash } from 'node:crypto';

/** O `<script>` com código na página; o de dados (`type` com JSON) não é executado. */
const INLINE_SCRIPT = /<script(?![^>]*\s(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/g;

/** A origem da API ao vivo (`https://…`), ou nada quando ela é o próprio site. */
function apiOrigin(apiBaseUrl) {
  try {
    return new URL(apiBaseUrl ?? '').origin;
  } catch {
    return undefined;
  }
}

/**
 * A política de conteúdo (CSP) da página: o navegador só executa os arquivos do próprio site
 * e os scripts escritos nela, cada um liberado pelo hash. Uma origem nova (uma API, uma
 * imagem de fora) precisa entrar aqui; os testes no navegador falham quando ela falta.
 *
 * @param {string} html
 * @param {string} [apiBaseUrl]
 */
export function contentSecurityPolicy(html, apiBaseUrl) {
  const api = apiOrigin(apiBaseUrl);
  const hashes = [...html.matchAll(INLINE_SCRIPT)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`
  );
  return Object.entries({
    'default-src': ["'self'"],
    'script-src': ["'self'", ...new Set(hashes)],
    // O React escreve as cores de cada estado no atributo `style`, que não aceita hash.
    'style-src': ["'self'", "'unsafe-inline'"],
    // O selo ao vivo vem da API.
    'img-src': ["'self'", 'data:', api],
    // As estrelas do cabeçalho vêm do GitHub.
    'connect-src': ["'self'", api, 'https://api.github.com'],
    // `blob:` é o PDF aberto no visualizador; o leitor do navegador conta como objeto.
    'frame-src': ["'self'", 'blob:'],
    'object-src': ["'self'", 'blob:'],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  })
    .map(([name, values]) => `${name} ${values.filter(Boolean).join(' ')}`)
    .join('; ');
}

/**
 * Põe a política na página. Vai logo depois do charset, porque só vale para o que vem depois
 * dela, e numa tag porque o GitHub Pages não deixa configurar cabeçalhos.
 *
 * @param {string} html
 * @param {string} [apiBaseUrl]
 */
export function withContentSecurityPolicy(html, apiBaseUrl) {
  const policy = contentSecurityPolicy(html, apiBaseUrl);
  const page = html.replace(
    /<meta charset="utf-8"\s*\/?>/i,
    (charset) => `${charset}\n<meta http-equiv="Content-Security-Policy" content="${policy}" />`
  );
  if (page === html) throw new Error('página sem <meta charset>: a CSP ficaria de fora');
  return page;
}
