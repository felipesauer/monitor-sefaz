import type { ComponentType } from 'react';
import type { Page } from './lib/pages.js';

/** O corpo de uma página: recebe a página e desenha o conteúdo dela. */
export type PageView = ComponentType<{ page: Page }>;

/**
 * Carrega só o código da página aberta. Cada página do site é um HTML próprio
 * (a navegação entre elas recarrega), então o navegador nunca precisa do código
 * das outras: antes ia tudo num arquivo só, e a home pagava para baixar e
 * compilar as abas de notícias, ranking e ocorrências.
 */
export async function loadPageView(page: Page): Promise<PageView> {
  switch (page.kind) {
    case 'uf': {
      const { UfPage } = await import('./pages/UfPage.js');
      return ({ page: p }) => (p.kind === 'uf' ? <UfPage uf={p.uf} /> : null);
    }
    case 'contingency': {
      const { ContingencyPage } = await import('./pages/ContingencyPage.js');
      return () => <ContingencyPage />;
    }
    case 'news': {
      const { NewsPage } = await import('./pages/NewsPage.js');
      return () => <NewsPage />;
    }
    case 'ranking': {
      const { RankingPage } = await import('./pages/RankingPage.js');
      return () => <RankingPage />;
    }
    case 'incidents': {
      const { IncidentsPage } = await import('./pages/IncidentsPage.js');
      return () => <IncidentsPage />;
    }
    case 'incident': {
      const { IncidentPage } = await import('./pages/IncidentPage.js');
      return () => <IncidentPage />;
    }
    case 'integrations': {
      const { IntegrationsPage } = await import('./pages/IntegrationsPage.js');
      return () => <IntegrationsPage />;
    }
    case 'reports':
    case 'report': {
      const { ReportsPage } = await import('./pages/ReportsPage.js');
      return ({ page: p }) => <ReportsPage month={p.kind === 'report' ? p.month : null} />;
    }
    case 'authorizer': {
      const { AuthorizerPage } = await import('./pages/AuthorizerPage.js');
      return ({ page: p }) => (p.kind === 'authorizer' ? <AuthorizerPage code={p.code} /> : null);
    }
    case 'nfse': {
      const { NfsePage } = await import('./pages/NfsePage.js');
      return () => <NfsePage />;
    }
    case 'bpe': {
      const { BpePage } = await import('./pages/BpePage.js');
      return () => <BpePage />;
    }
    case 'agenda': {
      const { AgendaPage } = await import('./pages/AgendaPage.js');
      return () => <AgendaPage />;
    }
    default: {
      const { DashboardPage } = await import('./pages/DashboardPage.js');
      return () => <DashboardPage />;
    }
  }
}
