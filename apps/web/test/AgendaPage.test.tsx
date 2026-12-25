import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentType, type NewsItemDTO } from '@monitor-sefaz/contracts';
import { AgendaPage } from '../src/pages/AgendaPage.js';

const NOW = new Date().toISOString();

const item = (title: string, over: Partial<NewsItemDTO>): NewsItemDTO => ({
  id: title,
  title,
  link: 'https://www.nfe.fazenda.gov.br/nt.pdf',
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: NOW.slice(0, 10),
  firstSeenAt: NOW,
  ...over,
});

const row = (homologation: string, production: string) => ({
  version: '1.00',
  scope: null,
  homologation,
  production,
});

function renderPage(items: NewsItemDTO[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['news'], { updatedAt: NOW, items });
  return render(
    <QueryClientProvider client={client}>
      <AgendaPage />
    </QueryClientProvider>
  );
}

const ITEMS = [
  item('Nota Técnica 2026.011 v1.00', {
    rollout: [row('11/01/2099', '18/01/2099')],
    rolloutReadAt: '2026-12-02T15:00:00.000Z',
  }),
  item('Nota Técnica CT-e 2026.004 v1.00', {
    documents: [DocumentType.CTe],
    rollout: [row('Implantada', '10/02/2099')],
  }),
  item('Nota Técnica 2026.012 v1.00', { rollout: [] }),
  item('AVISO: Alteração em datas', {
    category: 'news',
    link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022',
    dateNotice: [{ document: DocumentType.CTe, number: '2026.004' }],
  }),
];

const at = (url: string) => window.history.replaceState(null, '', url);

describe('AgendaPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    at('/');
  });

  it('separa produção de homologação e diz quando a data foi lida', () => {
    renderPage(ITEMS);
    const production = screen.getByRole('region', { name: /^Produção/ });
    expect(within(production).getAllByRole('listitem')).toHaveLength(2);
    expect(within(production).getByText('18/01/2099')).toBeInTheDocument();
    expect(within(production).getByText(/datas lidas em 02\/12\/2026/)).toBeInTheDocument();
    const homologation = screen.getByRole('region', { name: /^Homologação/ });
    expect(within(homologation).getAllByRole('listitem')).toHaveLength(1);
  });

  it('mostra o aviso posterior com o link dele e o que ficou sem data lida', () => {
    renderPage(ITEMS);
    expect(screen.getByRole('link', { name: 'AVISO: Alteração em datas' })).toHaveAttribute(
      'href',
      'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022'
    );
    const unread = screen.getByRole('region', { name: /^Sem data lida/ });
    expect(within(unread).getByText(/não achou a tabela de datas/)).toBeInTheDocument();
  });

  it('aberta de um dia para o outro, tira da lista a data que passou em Brasília', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-26T02:59:50.000Z'));
    renderPage([
      item('Nota Técnica 2026.011 v1.00', { rollout: [row('Implantada', '25/12/2026')] }),
      item('Nota Técnica 2026.012 v1.00', { rollout: [row('Implantada', '10/02/2099')] }),
    ]);
    const dates = () =>
      within(screen.getByRole('region', { name: /^Produção/ })).getAllByRole('listitem');
    expect(dates()).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(dates()).toHaveLength(1);
  });

  it('filtra por documento', () => {
    renderPage(ITEMS);
    fireEvent.click(screen.getByRole('button', { name: 'CT-e' }));
    const production = screen.getByRole('region', { name: /^Produção/ });
    expect(within(production).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: /^Sem data lida/ })).toBeNull();
  });

  it('abre filtrada pelo endereço e guarda nele a troca de filtro', () => {
    at('/agenda/?documento=CTe');
    renderPage(ITEMS);
    expect(screen.getByRole('button', { name: 'CT-e' })).toHaveAttribute('aria-pressed', 'true');
    const production = screen.getByRole('region', { name: /^Produção/ });
    expect(within(production).getAllByRole('listitem')).toHaveLength(1);
    expect(within(production).getByText('10/02/2099')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'MDF-e' }));
    expect(window.location.search).toBe('?documento=MDFe');
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    expect(window.location.search).toBe('');
  });

  it('um documento que não existe no endereço vale como todos', () => {
    at('/agenda/?documento=XYZ');
    renderPage(ITEMS);
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    const production = screen.getByRole('region', { name: /^Produção/ });
    expect(within(production).getAllByRole('listitem')).toHaveLength(2);
  });

  it('leva ao RSS e ao calendário, e avisa quando não há dado', () => {
    renderPage([]);
    expect(screen.getByRole('link', { name: 'Calendário (.ics)' })).toHaveAttribute(
      'href',
      '/agenda/agenda.ics'
    );
    expect(screen.getByRole('link', { name: 'RSS da agenda' })).toHaveAttribute(
      'href',
      '/agenda/feed.xml'
    );
    expect(screen.getByText(/não estão disponíveis|depois da próxima coleta/)).toBeInTheDocument();
  });
});
