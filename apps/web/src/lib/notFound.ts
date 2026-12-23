import { ALL_UFS, UF_INFO } from '@monitor-sefaz/catalog';
import { CONTINGENCY, INCIDENTS, NEWS, pagePath, RANKING } from './pages.js';

/** O arquivo que o GitHub Pages entrega quando o endereço não existe. */
export const NOT_FOUND_PATH = '404.html';

/**
 * A página de "endereço não encontrado". É sozinha, sem React: aparece em qualquer
 * caminho, e hidratar ali montaria a página que o caminho parece indicar. Os links
 * saem da raiz do site (`base`), porque um relativo quebraria em `/a/b/`.
 */
export function renderNotFound(base: string): string {
  const link = (href: string, text: string) => `<a href="${base}${href}">${text}</a>`;
  const states = [...ALL_UFS]
    .sort((a, b) => UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR'))
    .map((uf) => `<li>${link(pagePath({ kind: 'uf', uf }), UF_INFO[uf].nome)}</li>`)
    .join('\n');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Página não encontrada | Monitor SEFAZ</title>
<link rel="icon" type="image/svg+xml" href="${base}favicon.svg" />
<style>
  :root { color-scheme: light dark; --bg: #f7f8fa; --text: #1f2430; --dim: #5b6472; --link: #1d4ed8; }
  @media (prefers-color-scheme: dark) { :root { --bg: #14171e; --text: #e6e8ee; --dim: #a3abb8; --link: #93b4ff; } }
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  main { max-width: 44rem; margin: 0 auto; padding: 48px 16px; }
  h1 { margin: 8px 0; font-size: 28px; line-height: 1.2; }
  h2 { margin: 32px 0 8px; font-size: 18px; }
  p { margin: 0 0 16px; color: var(--dim); }
  a { color: var(--link); display: inline-block; padding: 4px 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  .paginas { display: flex; flex-wrap: wrap; gap: 0 20px; }
  .estados { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0 16px; }
</style>
</head>
<body>
<main>
<strong>Monitor SEFAZ</strong>
<h1>Página não encontrada</h1>
<p>Este endereço não existe no site. Confira se ele foi digitado certo ou siga por um dos links abaixo.</p>
<ul class="paginas">
<li>${link('', 'Painel com o status de agora')}</li>
<li>${link(pagePath(CONTINGENCY), 'Contingência')}</li>
<li>${link(pagePath(INCIDENTS), 'Ocorrências')}</li>
<li>${link(pagePath(RANKING), 'Disponibilidade')}</li>
<li>${link(pagePath(NEWS), 'Notícias')}</li>
</ul>
<h2>Status por estado</h2>
<ul class="estados">
${states}
</ul>
</main>
</body>
</html>
`;
}
