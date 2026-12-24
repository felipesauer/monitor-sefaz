import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Root } from './Root.js';
import { PageFailure } from './components/PageFailure.js';
import { loadPageView, type PageView } from './pageViews.js';
import { pageFromId, pageFromPath } from './lib/pages.js';
import { REPORTS_SEED_ID } from './lib/reports.js';
import { retryOnce } from './lib/retry.js';
import './styles.css';

/** Espera a página assentar antes de renovar os avisos, para não disputar com ela. */
const PUSH_RENEW_DELAY_MS = 5_000;

const queryClient = new QueryClient();

// As páginas de relatório vêm com os relatórios embutidos (o mesmo JSON que o
// pré-render usou), para a hidratação bater com o HTML sem esperar um fetch.
const reportsSeed = document.getElementById(REPORTS_SEED_ID)?.textContent;
if (reportsSeed) {
  try {
    queryClient.setQueryData(['monthly-reports'], JSON.parse(reportsSeed));
  } catch {
    // JSON ilegível: a página busca o arquivo como as outras.
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento #root não encontrado');
}

// O build pré-renderiza o HTML (scripts/prerender.js), e aí o React só hidrata
// o que chegou, a página é a que o data-page diz. No `vite dev` não há
// pré-render: o #root vem vazio e a página sai do caminho da URL.
const prerendered = rootElement.firstElementChild;
const page =
  pageFromId(prerendered?.getAttribute('data-page') ?? '') ??
  pageFromPath(window.location.pathname, import.meta.env.BASE_URL);

// Só o código da página aberta é baixado; o HTML pré-renderizado já pede esse
// arquivo com <link rel="modulepreload">, então ele chega junto com o principal.
const open = (View: PageView): void => {
  const app = (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <Root page={page} View={View} />
      </QueryClientProvider>
    </StrictMode>
  );

  if (prerendered) {
    hydrateRoot(rootElement, app);
  } else {
    createRoot(rootElement).render(app);
  }
};

retryOnce(() => loadPageView(page)).then(open, () => {
  // O HTML pré-renderizado continua na tela, com o que não muda; o aviso vai em cima.
  const notice = document.createElement('div');
  document.body.prepend(notice);
  createRoot(notice).render(<PageFailure />);
});

// Quem tem avisos ligados renova a assinatura no Worker, em segundo plano.
setTimeout(() => {
  import('./lib/push.js').then(({ renewPush }) => renewPush()).catch(() => {});
}, PUSH_RENEW_DELAY_MS);
