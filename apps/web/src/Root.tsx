import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App } from './App.js';
import { loadPageView, type PageView } from './pageViews.js';
import { PageBoundary } from './components/PageFailure.js';
import {
  anchorId,
  internalLink,
  linkPage,
  loadFully,
  navigate,
  setNavigationListener,
  takeOverScroll,
} from './lib/navigation.js';
import { pageFromKnownPath, pagePath, type Page } from './lib/pages.js';

interface Shown {
  page: Page;
  View: PageView;
  /** Para onde rolar depois de desenhar: uma âncora, uma posição salva ou o topo. */
  scroll: { hash: string; y: number } | null;
}

/**
 * A raiz no navegador: desenha a página aberta e troca de página por dentro
 * quando alguém clica num link do site ou usa voltar/avançar. O primeiro
 * desenho é o mesmo do HTML pré-renderizado, então a hidratação bate.
 */
export function Root({ page, View }: { page: Page; View: PageView }) {
  const [shown, setShown] = useState<Shown>({ page, View, scroll: null });
  const current = useRef<Pick<Shown, 'page' | 'View'>>({ page, View });
  const seq = useRef(0);
  const siteUrl = useRef<string | null>(null);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    // A URL pública sai do canonical que o prerender escreveu; no `vite dev`
    // não há canonical, e a origem local serve.
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
    const own = pagePath(page);
    siteUrl.current =
      canonical && canonical.endsWith(own)
        ? canonical.slice(0, canonical.length - own.length)
        : `${window.location.origin}${base}`;
    const releaseScroll = takeOverScroll();

    const show = (next: Page, hash: string, y: number) => {
      const n = ++seq.current;
      const scroll = { hash, y };
      // A própria página (uma âncora, ou o link dela): só rola. Montar de novo
      // apagaria o que a pessoa escolheu nela.
      if (pagePath(next) === pagePath(current.current.page)) {
        setShown({ ...current.current, scroll });
        return;
      }
      loadPageView(next).then(
        (NextView) => {
          if (n !== seq.current) return;
          current.current = { page: next, View: NextView };
          setShown({ ...current.current, scroll });
          // Sem o código do título, a página nova já está na tela: fica o título antigo.
          updateHead(next, siteUrl.current ?? '').catch(() => {});
        },
        () => {
          // O endereço já é o da página nova: recarregar abre ela.
          if (n === seq.current) loadFully();
        }
      );
    };

    const stop = setNavigationListener((next, hash) => show(next, hash, 0));
    const onClick = (e: MouseEvent) => {
      const link = internalLink(e, base);
      if (!link) return;
      e.preventDefault();
      navigate(link.page, link.url.hash, link.url.search);
    };
    const onPop = (e: PopStateEvent) => {
      const next = pageFromKnownPath(window.location.pathname, base);
      if (!next) {
        loadFully();
        return;
      }
      const y = (e.state as { scrollY?: number } | null)?.scrollY ?? 0;
      show(next, window.location.hash, y);
    };
    // Começa a baixar o código da página quando o mouse passa no link.
    const onIntent = (e: Event) => {
      const anchor = (e.target as Element | null)?.closest?.('a[href]');
      if (anchor instanceof HTMLAnchorElement) {
        const link = linkPage(anchor, base);
        // Só adianta o download; se falhar, o clique trata.
        if (link) loadPageView(link.page).catch(() => {});
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('pointerover', onIntent, { passive: true });
    document.addEventListener('focusin', onIntent);
    window.addEventListener('popstate', onPop);
    return () => {
      stop();
      releaseScroll();
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerover', onIntent);
      document.removeEventListener('focusin', onIntent);
      window.removeEventListener('popstate', onPop);
    };
    // A página inicial só conta para achar a URL pública, uma vez.
  }, []);

  useLayoutEffect(() => {
    const scroll = shown.scroll;
    if (!scroll) return;
    const target = scroll.hash ? document.getElementById(anchorId(scroll.hash)) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, scroll.y);
    // Leitor de tela e teclado começam pelo título da página nova. Também quando o `#`
    // não é uma âncora dela: na página de uma ocorrência, ele diz qual ocorrência é.
    if (!target) {
      const h1 = document.querySelector<HTMLElement>('h1');
      if (h1) {
        if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
        h1.focus({ preventScroll: true });
      }
    }
  }, [shown]);

  return (
    <PageBoundary pageKey={pagePath(shown.page)}>
      <App page={shown.page} View={shown.View} />
    </PageBoundary>
  );
}

/** Título, descrição, canonical e Open Graph da página nova, como o prerender os escreve. */
async function updateHead(page: Page, siteUrl: string): Promise<void> {
  const { pageMeta } = await import('./lib/seo.js');
  const ld = document.querySelector('script[type="application/ld+json"]');
  const lastmod = /"dateModified":"([^"]+)"/.exec(ld?.textContent ?? '')?.[1] ?? '';
  const meta = pageMeta(page, siteUrl, lastmod);
  // A página de uma ocorrência escreve o próprio título, com o documento e o dia.
  if (page.kind !== 'incident') document.title = meta.title;
  const set = (selector: string, attr: string, value: string) =>
    document.querySelector(selector)?.setAttribute(attr, value);
  set('meta[name="description"]', 'content', meta.description);
  set('link[rel="canonical"]', 'href', meta.url);
  set('meta[property="og:url"]', 'content', meta.url);
  set('meta[property="og:title"]', 'content', meta.ogTitle);
  set('meta[property="og:description"]', 'content', meta.ogDescription);
  set('meta[name="twitter:title"]', 'content', meta.ogTitle);
  set('meta[name="twitter:description"]', 'content', meta.twitterDescription);
  if (ld) ld.textContent = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
}
