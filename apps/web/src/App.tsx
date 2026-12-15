import { DashboardPage } from './pages/DashboardPage.js';
import { UfPage } from './pages/UfPage.js';
import { ContingencyPage } from './pages/ContingencyPage.js';
import { NewsPage } from './pages/NewsPage.js';
import { RankingPage } from './pages/RankingPage.js';
import { IncidentsPage } from './pages/IncidentsPage.js';
import { pageId, type Page } from './lib/pages.js';

function PageBody({ page }: { page: Page }) {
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
    default:
      return <DashboardPage />;
  }
}

export function App({ page }: { page: Page }) {
  // O data-page vai no HTML pré-renderizado: é como o cliente sabe qual
  // página hidratar sem depender do formato da URL.
  return (
    <div data-page={pageId(page)}>
      <PageBody page={page} />
    </div>
  );
}
