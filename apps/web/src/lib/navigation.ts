import { pageFromKnownPath, pageHref, type Page } from './pages.js';

/**
 * Navegação por dentro do site. Cada página continua sendo um HTML
 * pré-renderizado (é o que o buscador e quem abre um link direto recebem), mas,
 * com o site já aberto, um clique num link interno troca só o conteúdo: sem
 * recarregar, sem baixar de novo os dados que já estão na tela e sem o layout
 * pular. O Root (src/Root.tsx) é quem escuta e desenha a página nova.
 */

type Listener = (page: Page, hash: string) => void;

let listener: Listener | null = null;

/** O Root se registra aqui; devolve a função que tira o registro. */
export function setNavigationListener(next: Listener): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

/** Guarda a rolagem da página atual no histórico, para o "voltar" devolver ao mesmo ponto. */
export function rememberScroll(): void {
  const state: unknown = window.history.state;
  window.history.replaceState(
    { ...(state && typeof state === 'object' ? state : {}), scrollY: window.scrollY },
    ''
  );
}

/** O texto da âncora de um `#`. Um `#50%` não é um código válido: vale como veio. */
export function anchorId(hash: string): string {
  const raw = hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Onde a página estava ao sair dela, para o navegador que não volta sozinho ao ponto. */
const LEFT_AT_KEY = 'monitor-sefaz:left-at';

/** O endereço já é o de outra página, e a rolagem ainda é a da anterior: não serve para ela. */
let openingAnother = false;

function saveLeftAt(): void {
  try {
    const left = { href: window.location.href, y: openingAnother ? 0 : window.scrollY };
    window.sessionStorage.setItem(LEFT_AT_KEY, JSON.stringify(left));
  } catch {
    // Sem armazenamento (cookies bloqueados), fica o que o navegador fizer.
  }
}

/** O ponto em que esta página ficou, ao recarregar ou voltar a ela; fora disso, 0. */
function leftAt(): number {
  const [entry] = window.performance.getEntriesByType('navigation');
  const type = (entry as PerformanceNavigationTiming | undefined)?.type;
  if (type !== 'reload' && type !== 'back_forward') return 0;
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(LEFT_AT_KEY) ?? 'null');
    const { href, y } = (saved ?? {}) as { href?: unknown; y?: unknown };
    return href === window.location.href && typeof y === 'number' ? y : 0;
  } catch {
    return 0;
  }
}

/**
 * Com o site aberto, é ele que rola a página ao voltar e avançar (o conteúdo chega depois do
 * endereço). Ao sair, devolve o controle ao navegador, que guarda o modo junto com a rolagem:
 * recarregar, ou voltar de outro site, cai no mesmo ponto. O controle só é tomado no
 * `pageshow`, depois que o navegador já rolou. O Safari não rola: aí vale o ponto guardado na
 * saída. Devolve a função que desfaz.
 */
export function takeOverScroll(): () => void {
  if (!('scrollRestoration' in window.history)) return () => {};
  const take = (): void => {
    window.history.scrollRestoration = 'manual';
    const left = window.scrollY === 0 ? leftAt() : 0;
    // `instant`: a folha de estilo anima a rolagem, e aqui a página ainda está abrindo.
    if (left > 0) window.scrollTo({ top: left, behavior: 'instant' });
  };
  const release = (): void => {
    saveLeftAt();
    window.history.scrollRestoration = 'auto';
  };
  if (document.readyState === 'complete') take();
  window.addEventListener('pageshow', take);
  window.addEventListener('pagehide', release);
  return () => {
    window.removeEventListener('pageshow', take);
    window.removeEventListener('pagehide', release);
  };
}

/**
 * Vai para uma página do site. Sem o Root ouvindo (ainda hidratando, ou em
 * teste), cai na navegação normal do navegador.
 */
export function navigate(page: Page, hash = '', search = ''): void {
  const href = `${pageHref(page)}${search}${hash}`;
  if (!listener) {
    window.location.assign(href);
    return;
  }
  rememberScroll();
  window.history.pushState({ scrollY: 0 }, '', href);
  listener(page, hash);
}

/**
 * Abre o endereço atual com carga completa. Depois de um deploy, o código das outras
 * páginas muda de nome e quem deixou o site aberto não acha mais o antigo: o HTML
 * novo traz os nomes certos.
 */
export function loadFully(): void {
  openingAnother = true;
  window.location.reload();
}

/**
 * O link interno que este clique deve trocar por dentro, ou `null` quando o
 * navegador deve seguir sozinho: tecla de nova aba, outro botão do mouse,
 * `target`, `download`, outro domínio, arquivo que não é página, ou só uma
 * âncora na mesma página.
 */
export function internalLink(
  event: Pick<
    MouseEvent,
    'target' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'
  >,
  base: string,
  here: Location = window.location
): { page: Page; url: URL } | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  // Os estados do mapa são <a> de SVG: também navegam sem recarregar.
  if (!anchor || anchor.localName !== 'a') return null;
  return linkPage(anchor, base, here);
}

/** A página para onde um `<a>` aponta, se for uma página deste site. */
export function linkPage(
  anchor: Element,
  base: string,
  here: Location = window.location
): { page: Page; url: URL } | null {
  const target = anchor.getAttribute('target');
  if ((target && target !== '_self') || anchor.hasAttribute('download')) return null;
  const href = anchor.getAttribute('href');
  if (href == null) return null;
  const url = new URL(href, here.href);
  if (url.origin !== here.origin) return null;
  const page = pageFromKnownPath(url.pathname, base);
  if (!page) return null;
  if (url.pathname === here.pathname) {
    // Âncora na própria página: o navegador já rola até ela.
    if (url.hash) return null;
    // Outro filtro da mesma página: ela só lê o endereço ao abrir.
    if (url.search && url.search !== here.search) return null;
    // O link da própria página não desmonta nada: os filtros escolhidos seguem no endereço.
    url.search = here.search;
  }
  return { page, url };
}
