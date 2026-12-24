import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentType, type NewsItemDTO } from '@monitor-sefaz/contracts';
import { BpePage } from '../src/pages/BpePage.js';

const NOW = new Date().toISOString();

afterEach(() => {
  vi.useRealTimers();
});

const service = (uf: string, authorizer: string, state: string, source: string) => ({
  id: `BPe:${uf}`,
  document: 'BPe',
  uf,
  authorizer,
  environment: 'production',
  state,
  cStat: 107,
  xMotivo: null,
  latencyMs: 0,
  source,
  sourceCheckedAt: '19:00:05',
  error: null,
  checkedAt: NOW,
});

const item = (title: string, over: Partial<NewsItemDTO>): NewsItemDTO => ({
  id: title,
  title,
  link: 'https://www.cte.fazenda.gov.br/nt',
  source: 'Portal do CT-e',
  category: 'technical-note',
  documents: [DocumentType.BPe],
  publishedAt: '2026-12-07',
  firstSeenAt: NOW,
  ...over,
});

function renderPage(generatedAt = new Date().toISOString()) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['status'], {
    environment: 'production',
    generatedAt,
    services: [
      service('SP', 'SP', 'DOWN', 'sefapr'),
      service('AC', 'SVRS', 'OPERATIONAL', 'svrs'),
      service('BA', 'SVRS', 'OPERATIONAL', 'svrs'),
    ],
  });
  client.setQueryData(['news'], {
    updatedAt: NOW,
    items: [
      item('Nota Técnica BP-e 2026.006 v1.00', {
        taxReform: true,
        rollout: [{ version: '1.00', scope: null, homologation: '02/2099', production: '03/2099' }],
        note: {
          impact: ['event', 'tax'],
          changes: ['Criação do evento de embarque'],
          events: [],
          rules: [],
        },
      }),
      item('Link para o MOC Online', { category: 'news', summary: 'Documentação digital.' }),
      item('Nota Técnica da NF-e', { documents: [DocumentType.NFe] }),
    ],
  });
  client.setQueryData(['incident-archive'], { v: 1, since: NOW, updatedAt: NOW, runs: [] });
  return render(
    <QueryClientProvider client={client}>
      <BpePage />
    </QueryClientProvider>
  );
}

const section = (name: string) => screen.getByRole('region', { name });

describe('BpePage', () => {
  it('mostra quem está fora e junta os estados do mesmo autorizador', () => {
    renderPage();
    expect(
      screen.getByText('Com problema agora', { selector: 'dt' }).parentElement
    ).toHaveTextContent('SP');
    const status = within(section('Quem autoriza, e como está agora'));
    expect(status.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'SVRS',
      'SEFAZ-SP',
    ]);
    expect(status.getByText('Fonte: Monitor Nacional DF-e (SEFA-PR)')).toBeVisible();
  });

  it('com a coleta parada, avisa e não chama a leitura de agora', () => {
    renderPage(new Date(Date.now() - 5 * 3_600_000).toISOString());
    expect(screen.getByText(/Sem coleta nova há 5 h/)).toBeInTheDocument();
    expect(screen.getByText('Com problema na última leitura')).toBeInTheDocument();
    expect(section('Quem autoriza, e como estava na última leitura')).toBeInTheDocument();
  });

  it('mostra a data de produção da Nota Técnica', () => {
    renderPage();
    const production = within(section('Entrada em produção'));
    expect(production.getByText('03/2099')).toBeVisible();
    expect(production.getAllByText('Vai entrar')[0]).toBeVisible();
    expect(production.getByText('Imposto ou valor')).toBeVisible();
    expect(production.getByText('Criação do evento de embarque')).toBeInTheDocument();
  });

  it('atualiza a fase da produção quando vira o dia em Brasília', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T02:59:50.000Z'));

    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });

    client.setQueryData(['status'], {
      environment: 'production',
      generatedAt: NOW,
      services: [],
    });
    client.setQueryData(['news'], {
      updatedAt: NOW,
      items: [
        item('Nota Técnica BP-e 2026.006 v1.00', {
          rollout: [
            {
              version: '1.00',
              scope: null,
              homologation: '02/2099',
              production: '25/12/2026',
            },
          ],
        }),
      ],
    });
    client.setQueryData(['incident-archive'], {
      v: 1,
      since: NOW,
      updatedAt: NOW,
      runs: [],
    });

    render(
      <QueryClientProvider client={client}>
        <BpePage />
      </QueryClientProvider>
    );

    const production = within(section('Entrada em produção'));
    expect(production.getAllByText('Vai entrar').length).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(15_000);
    });

    expect(production.getAllByText('Data já passou').length).toBeGreaterThan(0);
  });

  it('só traz publicações do BP-e, e o filtro deixa só as da reforma', () => {
    renderPage();
    const news = within(section('Notícias do BP-e'));
    expect(news.getByText('Documentação digital.')).toBeVisible();
    expect(news.queryByText('Nota Técnica da NF-e')).toBeNull();
    fireEvent.click(news.getByRole('button', { name: /^Reforma tributária/ }));
    expect(news.queryByText('Documentação digital.')).toBeNull();
    expect(news.getByText('Nota Técnica BP-e 2026.006 v1.00')).toBeVisible();
  });

  it('já vem com tudo do BP-e marcado para o Slack', () => {
    renderPage();
    expect(screen.getByLabelText('Comando do Slack: Tudo do BP-e')).toHaveTextContent(
      'bpe/feed.xml'
    );
  });
});
