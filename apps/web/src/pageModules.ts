import type { Page } from './lib/pages.js';

/**
 * O módulo de cada tipo de página, como o build os separa (as chaves do
 * manifesto do Vite). O pré-render usa para o modulepreload de cada página; o
 * carregamento no navegador fica em `pageViews.tsx`.
 */
export const PAGE_MODULES: Record<Page['kind'], string> = {
  home: 'src/pages/DashboardPage.tsx',
  uf: 'src/pages/UfPage.tsx',
  contingency: 'src/pages/ContingencyPage.tsx',
  news: 'src/pages/NewsPage.tsx',
  ranking: 'src/pages/RankingPage.tsx',
  incidents: 'src/pages/IncidentsPage.tsx',
  incident: 'src/pages/IncidentPage.tsx',
  integrations: 'src/pages/IntegrationsPage.tsx',
  nfse: 'src/pages/NfsePage.tsx',
  bpe: 'src/pages/BpePage.tsx',
  agenda: 'src/pages/AgendaPage.tsx',
  reports: 'src/pages/ReportsPage.tsx',
  report: 'src/pages/ReportsPage.tsx',
  authorizer: 'src/pages/AuthorizerPage.tsx',
};
