import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/App.js';
import { HOME, type Page } from '../src/lib/pages.js';
import { StaticPageView } from '../src/staticPageView.js';
import { loadPageView, type PageView } from '../src/pageViews.js';

function tree(page: Page, View: PageView) {
  return (
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <App page={page} View={View} />
      </QueryClientProvider>
    </StrictMode>
  );
}

/**
 * Renderiza como o prerender e hidrata como o navegador. Qualquer diferença
 * entre os dois markups vira erro de hidratação: e o React descartaria o HTML
 * pré-renderizado para renderizar tudo de novo no cliente.
 */
async function hydrate(page: Page = HOME): Promise<{ container: HTMLElement; errors: unknown[] }> {
  const container = document.createElement('div');
  // O pré-render usa todas as páginas de uma vez; o navegador carrega só a aberta.
  container.innerHTML = renderToString(tree(page, StaticPageView));
  const View = await loadPageView(page);
  document.body.appendChild(container);

  const errors: unknown[] = [];
  const consoleError = vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args);
  });
  let root: Root | undefined;
  await act(async () => {
    root = hydrateRoot(container, tree(page, View), {
      onRecoverableError: (err) => errors.push(err),
    });
  });
  consoleError.mockRestore();
  roots.push(root!);
  return { container, errors };
}

const roots: Root[] = [];

describe('hidratação do HTML pré-renderizado', () => {
  // O fetch do status nunca resolve: o teste é sobre o primeiro render.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {}))
  );

  afterEach(() => {
    act(() => roots.splice(0).forEach((r) => r.unmount()));
    document.body.innerHTML = '';
    document.documentElement.classList.remove('dark');
  });

  it('hidrata a home sem divergência de markup', async () => {
    const { errors } = await hydrate();
    expect(errors).toEqual([]);
  });

  it('hidrata igual com o tema escuro já aplicado no <html>', async () => {
    document.documentElement.classList.add('dark');
    const { errors } = await hydrate();
    expect(errors).toEqual([]);
  });

  it('hidrata a página de uma UF sem divergência de markup', async () => {
    const { errors } = await hydrate({ kind: 'uf', uf: 'SP' });
    expect(errors).toEqual([]);
  });

  it('hidrata as abas de contingência e de notícias sem divergência de markup', async () => {
    for (const page of [{ kind: 'contingency' }, { kind: 'news' }] as const) {
      const { errors } = await hydrate(page);
      expect(errors).toEqual([]);
    }
  });

  it('hidrata o registro de uma ocorrência com o # já no endereço', async () => {
    window.history.replaceState(null, '', '/ocorrencia/#CTe-MT-20261215T1605Z');
    const { errors } = await hydrate({ kind: 'incident' });
    expect(errors).toEqual([]);
    window.history.replaceState(null, '', '/');
  });

  it('a home vem em pedaços que hidratam depois do topo (mapa, gráficos, estados, rodapé)', () => {
    const html = renderToString(tree(HOME, StaticPageView));
    // Cada fronteira de Suspense pronta sai no HTML entre <!--$--> e <!--/$-->.
    expect(html.match(/<!--\$-->/g)?.length).toBe(4);
    // O topo (cabeçalho e números) fica fora delas e hidrata primeiro.
    expect(html.indexOf('<header')).toBeLessThan(html.indexOf('<!--$-->'));
  });

  it('desenha o mapa assim que hidrata', async () => {
    const { container } = await hydrate();
    expect(container.querySelectorAll('svg[viewBox="0 0 620 640"] path').length).toBe(27);
  });
});
