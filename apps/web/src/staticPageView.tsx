import { DashboardPage } from './pages/DashboardPage.js';
import { UfPage } from './pages/UfPage.js';
import { ContingencyPage } from './pages/ContingencyPage.js';
import { NewsPage } from './pages/NewsPage.js';
import { RankingPage } from './pages/RankingPage.js';
import { IncidentsPage } from './pages/IncidentsPage.js';
import { IncidentPage } from './pages/IncidentPage.js';
import { IntegrationsPage } from './pages/IntegrationsPage.js';
import { AgendaPage } from './pages/AgendaPage.js';
import { BpePage } from './pages/BpePage.js';
import { NfsePage } from './pages/NfsePage.js';
import { ReportsPage } from './pages/ReportsPage.js';
import { AuthorizerPage } from './pages/AuthorizerPage.js';
import type { Page } from './lib/pages.js';

/**
 * Todas as páginas num componente só, para o pré-render (que renderiza todas
 * de uma vez). No navegador, `loadPageView` carrega só a página aberta.
 */
export function StaticPageView({ page }: { page: Page }) {
  switch (page.kind) {
    case 'uf':
      return <UfPage uf={page.uf} />;
    case 'contingency':
      return <ContingencyPage />;
    case 'news':
      return <NewsPage />;
    case 'ranking':
      return <RankingPage />;
    case 'incidents':
      return <IncidentsPage />;
    case 'incident':
      return <IncidentPage />;
    case 'integrations':
      return <IntegrationsPage />;
    case 'nfse':
      return <NfsePage />;
    case 'bpe':
      return <BpePage />;
    case 'agenda':
      return <AgendaPage />;
    case 'reports':
      return <ReportsPage month={null} />;
    case 'report':
      return <ReportsPage month={page.month} />;
    case 'authorizer':
      return <AuthorizerPage code={page.code} />;
    default:
      return <DashboardPage />;
  }
}
