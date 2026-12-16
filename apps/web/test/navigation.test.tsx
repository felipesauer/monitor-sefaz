import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Page } from '../src/lib/pages.js';
import { pageFromKnownPath, pageHref } from '../src/lib/pages.js';
import { internalLink } from '../src/lib/navigation.js';

vi.mock('../src/pageViews.js', () => ({
  loadPageView: async (page: Page) =>
    function View({ page: p }: { page: Page }) {
      const name = p.kind === 'uf' ? `Estado ${p.uf}` : `Página ${p.kind}`;
      return (
        <main>
          <h1>{name}</h1>
          <a href={pageHref({ kind: 'uf', uf: 'MT' })}>Ir para MT</a>
          <a href={pageHref({ kind: 'incidents' })}>Ocorrências</a>
          <a href={`${pageHref({ kind: 'home' })}feed.xml`}>Feed</a>
          <a href={pageHref({ kind: 'home' })} target="_blank" rel="noreferrer">
            Nova aba
          </a>
          <span data-testid="kind">{page.kind}</span>
        </main>
      );
    },
}));

const { Root } = await import('../src/Root.js');
const { loadPageView } = await import('../src/pageViews.js');

describe('pageFromKnownPath', () => {
  it('reconhece só os caminhos que são páginas', () => {
    expect(pageFromKnownPath('/b/', '/b/')).toEqual({ kind: 'home' });
    expect(pageFromKnownPath('/b/index.html', '/b/')).toEqual({ kind: 'home' });
    expect(pageFromKnownPath('/b/sefaz-mt/', '/b/')).toEqual({ kind: 'uf', uf: 'MT' });
    expect(pageFromKnownPath('/b/ocorrencias/index.html', '/b/')).toEqual({ kind: 'incidents' });
    expect(pageFromKnownPath('/b/feed.xml', '/b/')).toBeNull();
    expect(pageFromKnownPath('/b/data/status.json', '/b/')).toBeNull();
    expect(pageFromKnownPath('/b/sefaz-zz/', '/b/')).toBeNull();
    expect(pageFromKnownPath('/outro/', '/b/')).toBeNull();
  });
});

describe('internalLink', () => {
  const click = (a: Element, extra: Partial<MouseEvent> = {}) =>
    internalLink(
      {
        target: a,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        ...extra,
      },
      '/'
    );
  const link = (href: string, attrs: Record<string, string> = {}) => {
    const a = document.createElement('a');
    a.href = href;
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
    document.body.append(a);
    return a;
  };
  afterEach(() => document.body.replaceChildren());

  it('troca por dentro um clique simples num link de página', () => {
    expect(click(link('/sefaz-mt/'))?.page).toEqual({ kind: 'uf', uf: 'MT' });
  });

  it('troca por dentro o clique num estado do mapa (link de SVG)', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const a = document.createElementNS('http://www.w3.org/2000/svg', 'a');
    a.setAttribute('href', '/sefaz-ba/');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    a.append(path);
    svg.append(a);
    document.body.append(svg);
    expect(click(path)?.page).toEqual({ kind: 'uf', uf: 'BA' });
  });

  it('deixa o navegador seguir em nova aba, arquivo, outro site e âncora', () => {
    expect(click(link('/sefaz-mt/'), { ctrlKey: true })).toBeNull();
    expect(click(link('/sefaz-mt/'), { button: 1 })).toBeNull();
    expect(click(link('/sefaz-mt/', { target: '_blank' }))).toBeNull();
    expect(click(link('/feed.xml'))).toBeNull();
    expect(click(link('https://example.com/sefaz-mt/'))).toBeNull();
    expect(click(link(`${window.location.pathname}#mapa`))).toBeNull();
  });
});

describe('Root', () => {
  it('troca a página sem recarregar, muda a URL e o título, e volta com o histórico', async () => {
    window.history.replaceState(null, '', '/');
    document.head.innerHTML = '<title>Inicial</title><meta name="description" content="x" />';
    const home: Page = { kind: 'home' };
    render(<Root page={home} View={await loadPageView(home)} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Página home');

    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Ir para MT' }));
    });
    expect(await screen.findByRole('heading', { name: 'Estado MT' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sefaz-mt/');
    await vi.waitFor(() => expect(document.title).toMatch(/SEFAZ-MT/));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));

    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Ocorrências' }));
    });
    expect(await screen.findByRole('heading', { name: 'Página incidents' })).toBeInTheDocument();

    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(await screen.findByRole('heading', { name: 'Estado MT' })).toBeInTheDocument();
  });

  it('não intercepta link de arquivo nem de nova aba', async () => {
    window.history.replaceState(null, '', '/');
    const home: Page = { kind: 'home' };
    render(<Root page={home} View={await loadPageView(home)} />);
    const feed = screen.getByRole('link', { name: 'Feed' });
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    // jsdom não navega; basta ver que o clique não foi cancelado.
    feed.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    const blank = screen.getByRole('link', { name: 'Nova aba' });
    const ev2 = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    blank.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
    expect(screen.getByTestId('kind')).toHaveTextContent('home');
  });
});
