import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { Page } from '../src/lib/pages.js';
import { pageFromKnownPath, pageHref } from '../src/lib/pages.js';
import { internalLink } from '../src/lib/navigation.js';

const loadFully = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/navigation.js', async (original) => ({
  ...(await original<typeof import('../src/lib/navigation.js')>()),
  loadFully,
}));

vi.mock('../src/pageViews.js', () => ({
  loadPageView: vi.fn(async (page: Page) => {
    // Depois de um deploy, o arquivo desta página já não existe com o nome antigo.
    if (page.kind === 'news') throw new TypeError('Failed to fetch dynamically imported module');
    return function View({ page: p }: { page: Page }) {
      const [uf, setUf] = useState('SP');
      const name = p.kind === 'uf' ? `Estado ${p.uf}` : `Página ${p.kind}`;
      return (
        <main>
          <h1>{name}</h1>
          <a href={pageHref({ kind: 'uf', uf: 'MT' })}>Ir para MT</a>
          <a href={pageHref({ kind: 'incidents' })}>Ocorrências</a>
          <a href={pageHref({ kind: 'news' })}>Notícias</a>
          <a href={`${pageHref(p)}#rss`}>RSS</a>
          <a href={pageHref(p)}>Esta página</a>
          <a href={`${pageHref({ kind: 'incident' })}#CTe-MT-20261215T1605Z`}>Registro</a>
          <button onClick={() => setUf('MT')}>Escolher MT</button>
          <p id="rss">Escolhido: {uf}</p>
          <a href={`${pageHref({ kind: 'home' })}feed.xml`}>Feed</a>
          <a href={pageHref({ kind: 'home' })} target="_blank" rel="noreferrer">
            Nova aba
          </a>
          <span data-testid="kind">{page.kind}</span>
        </main>
      );
    };
  }),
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

  it('com um filtro no endereço, os links seguem trocando por dentro', () => {
    window.history.replaceState(null, '', '/ocorrencias/?uf=MT');
    expect(click(link('/sefaz-mt/'))?.url.search).toBe('');
    expect(click(link('/contingencia/?uf=MT'))?.url.search).toBe('?uf=MT');
    // O link da própria página mantém o filtro; com outro filtro, ela tem de abrir de novo.
    expect(click(link('/ocorrencias/'))?.url.search).toBe('?uf=MT');
    expect(click(link('/ocorrencias/?uf=SP'))).toBeNull();
    window.history.replaceState(null, '', '/');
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

  it('abre o registro de uma ocorrência com o # e o foco no título', async () => {
    window.history.replaceState(null, '', '/');
    document.head.innerHTML =
      '<title>Título da página</title><link rel="canonical" href="https://exemplo.com.br/" />';
    const home: Page = { kind: 'home' };
    render(<Root page={home} View={await loadPageView(home)} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Registro' }));
    });
    const h1 = await screen.findByRole('heading', { name: 'Página incident' });
    expect(window.location.hash).toBe('#CTe-MT-20261215T1605Z');
    expect(document.activeElement).toBe(h1);
    // O resto do <head> muda, mas o título é da própria página.
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href).toBe(
        'https://exemplo.com.br/ocorrencia/'
      )
    );
    expect(document.title).toBe('Título da página');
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

  it('abre o destino com carga completa quando o código da página não existe mais', async () => {
    window.history.replaceState(null, '', '/');
    const home: Page = { kind: 'home' };
    render(<Root page={home} View={await loadPageView(home)} />);
    await act(async () => {
      // O pré-carregamento do mouse também falha, e não pode virar erro solto.
      fireEvent.pointerOver(screen.getByRole('link', { name: 'Notícias' }));
    });
    expect(loadFully).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Notícias' }));
    });
    expect(window.location.pathname).toBe('/noticias/');
    expect(loadFully).toHaveBeenCalledTimes(1);
  });

  it('um # malformado não apaga a página', async () => {
    window.history.replaceState(null, '', '/integracoes/');
    const page: Page = { kind: 'integrations' };
    render(<Root page={page} View={await loadPageView(page)} />);
    await act(async () => {
      window.history.pushState(null, '', '/integracoes/#50%');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Página integrations');
  });

  it('um erro ao desenhar vira aviso com "Recarregar", e outra página volta a abrir', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.replaceState(null, '', '/');
    const Broken = (): never => {
      throw new Error('defeito');
    };
    render(<Root page={{ kind: 'home' }} View={Broken} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível abrir esta página.');
    loadFully.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Recarregar' }));
    expect(loadFully).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.history.pushState(null, '', '/sefaz-mt/');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(await screen.findByRole('heading', { name: 'Estado MT' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    vi.mocked(console.error).mockRestore();
  });

  it('num link da própria página, só rola: o que a pessoa escolheu fica', async () => {
    window.history.replaceState(null, '', '/integracoes/');
    const page: Page = { kind: 'integrations' };
    render(<Root page={page} View={await loadPageView(page)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Escolher MT' }));
    const scrollIntoView = vi.fn();
    document.getElementById('rss')!.scrollIntoView = scrollIntoView;

    // O navegador trata a âncora sozinho e avisa com um popstate.
    await act(async () => {
      window.history.pushState(null, '', '/integracoes/#rss');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(scrollIntoView).toHaveBeenCalled();
    expect(screen.getByText('Escolhido: MT')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Esta página' }));
    });
    expect(screen.getByText('Escolhido: MT')).toBeInTheDocument();
  });
});
