import { DocumentType } from '@monitor-sefaz/catalog';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { IncidentArchiveDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { loadSchemas } from '../src/api/loadSchemas.js';
import { ApiDataSource, LIVE_TIMEOUT_MS } from '../src/api/ApiDataSource.js';
import { HybridDataSource } from '../src/api/HybridDataSource.js';
import { StaticDataSource } from '../src/api/StaticDataSource.js';
import { DashboardPage } from '../src/pages/DashboardPage.js';
import { BpePage } from '../src/pages/BpePage.js';
import { IncidentsPage } from '../src/pages/IncidentsPage.js';
import { NewsPage } from '../src/pages/NewsPage.js';
import { NfsePage } from '../src/pages/NfsePage.js';
import { RankingPage } from '../src/pages/RankingPage.js';
import { ReportsPage } from '../src/pages/ReportsPage.js';
import { UfPage } from '../src/pages/UfPage.js';

/** O que cada arquivo responde: um corpo, ou um status HTTP de falha. */
type Files = Record<string, unknown>;

const NOW = new Date();

const archive: IncidentArchiveDTO = {
  v: 1,
  since: new Date(NOW.getTime() - 10 * 86_400_000).toISOString(),
  updatedAt: NOW.toISOString(),
  runs: [
    {
      id: 'NFe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: new Date(NOW.getTime() - 3 * 3_600_000).toISOString(),
      end: new Date(NOW.getTime() - 2 * 3_600_000).toISOString(),
    },
  ],
};

const status: StatusSnapshotDTO = {
  environment: 'production',
  generatedAt: NOW.toISOString(),
  services: [
    {
      id: 'NFe:MT',
      document: DocumentType.NFe,
      uf: 'MT',
      authorizer: 'MT',
      environment: 'production',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
      latencyMs: 200,
      error: null,
      checkedAt: NOW.toISOString(),
    },
  ],
};

/** Serve `files`; o que não está nele responde 503. O objeto pode mudar entre pedidos. */
function serve(files: Files, otherwise = 503): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const name = String(input).split('/').at(-1)!.split('?')[0]!;
      return name in files
        ? new Response(JSON.stringify(files[name]), { status: 200 })
        : new Response('falhou', { status: otherwise });
    })
  );
}

async function open(page: ReactNode): Promise<QueryClient> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
  });
  return client;
}

// Os schemas (com o Zod) só são importados quando uma tela precisa deles. Aqui o Vite os
// compila na hora, e com a suíte inteira rodando isso passava do prazo do primeiro teste.
beforeAll(() => loadSchemas());

const kpi = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('arquivo que falhou ao carregar', () => {
  it('Ocorrências não diz "0 ocorrências", e o botão tenta de novo', async () => {
    const files: Files = {};
    serve(files);
    await open(<IncidentsPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar as ocorrências.');
    expect(document.body).not.toHaveTextContent('0 ocorrências');
    expect(document.body).not.toHaveTextContent('Nenhum estado com queda');
    // Um gráfico vazio também diria que não houve nada, e empurraria o aviso para baixo.
    expect(document.body).not.toHaveTextContent('Ocorrências por dia');
    expect(document.body).not.toHaveTextContent('Nenhuma em andamento');
    expect(kpi('Ocorrências no período')).toHaveTextContent('n/d');

    files['incidents.json'] = archive;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByRole('heading', { name: '1 ocorrência no período' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Ocorrências sem o arquivo (404) avisa que ainda não há registro', async () => {
    serve({}, 404);
    await open(<IncidentsPage />);
    expect(await screen.findByText(/começa a ser gravado na próxima coleta/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.body).not.toHaveTextContent('0 ocorrências');
    expect(kpi('Ocorrências no período')).toHaveTextContent('n/d');
  });

  it('Notícias e Disponibilidade dizem que não carregaram, em vez de vazias', async () => {
    serve({});
    await open(<NewsPage />);
    expect(await screen.findByText(/Não foi possível carregar as publicações/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ainda não tem publicações');
    await open(<RankingPage />);
    expect(
      await screen.findByText(/Não foi possível carregar a disponibilidade do mês/)
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Ainda não há leituras suficientes');
  });

  it('Disponibilidade não conta as quedas de um mês que já saiu em parte do arquivo', async () => {
    const daily = {
      v: 1,
      updatedAt: '2027-02-10T12:00:00.000Z',
      days: { '2027-01-10': { 'NFe:MT': [280, 288] } },
    };
    const run = {
      id: 'NFe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: '2027-01-20T12:00:00.000Z',
      end: '2027-01-20T13:00:00.000Z',
    };
    const row = async (updatedAt: string) => {
      const since = new Date(Date.parse(updatedAt) - 90 * 86_400_000).toISOString();
      serve({
        'uptime-daily.json': daily,
        'incidents.json': { v: 1, since, updatedAt, runs: [run] },
      });
      await open(<RankingPage />);
      const text = (await screen.findByRole('row', { name: /Mato Grosso/ })).textContent;
      cleanup();
      return text;
    };
    expect(await row('2027-03-20T12:00:00.000Z')).toMatch(/11\s?h/);
    expect(await row('2027-04-10T12:00:00.000Z')).toMatch(/n\/dn\/d$/);
  });

  it('a página do estado não afirma que não houve queda', async () => {
    serve({ 'status.json': status });
    await open(<UfPage uf="MT" />);
    expect(await screen.findByText(/Não foi possível carregar as ocorrências/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Nenhuma queda registrada');
    expect(kpi('Última queda')).toHaveTextContent('n/d');
  });
});

describe('aba sem o arquivo dela numa instalação própria', () => {
  const PAGES: [string, ReactNode, RegExp][] = [
    ['Ocorrências', <IncidentsPage />, /^As ocorrências não estão disponíveis nesta instalação/],
    ['Notícias', <NewsPage />, /^As notícias não estão disponíveis nesta instalação/],
    ['Disponibilidade', <RankingPage />, /^A disponibilidade do mês não está disponível nesta/],
    ['NFS-e', <NfsePage />, /^A medição da NFS-e Nacional não está disponível nesta instalação/],
    ['Relatórios', <ReportsPage month={null} />, /^Os relatórios mensais não estão disponíveis/],
    ['BP-e', <BpePage />, /^As ocorrências não estão disponíveis nesta instalação/],
  ];

  it.each(PAGES)('%s diz que o dado não está disponível ali', async (_name, page, text) => {
    vi.stubEnv('VITE_API_BASE_URL', '/');
    serve({ 'status.json': status }, 404);
    await open(page);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('próxima coleta');
    expect(document.body).not.toHaveTextContent('Ainda não há');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('no site público, com a API em outro endereço, segue dizendo quando aparece', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://worker.example');
    serve({}, 404);
    await open(<NfsePage />);
    expect(await screen.findByText(/aparece depois da próxima coleta/)).toBeInTheDocument();
  });
});

describe('painel com o status falhando', () => {
  it('na primeira carga, o topo diz que não leu, em vez de "Carregando" para sempre', async () => {
    serve({});
    await open(<DashboardPage />);
    expect(
      await screen.findByRole('heading', { name: 'Não foi possível ler o status agora' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled();
    expect(document.body).not.toHaveTextContent('Lendo o status ao vivo');
    expect(document.body).not.toHaveTextContent('Nenhuma queda ou instabilidade');
  });

  it('numa atualização que falha, mantém os estados na tela e avisa', async () => {
    const files: Files = { 'status.json': status, 'history-compact.json': {}, 'history.json': {} };
    serve(files);
    const client = await open(<DashboardPage />);
    const link = () => screen.queryAllByRole('link', { name: /Mato Grosso/ }).length;
    await waitFor(() => expect(link()).toBeGreaterThan(0));
    const before = link();

    delete files['status.json'];
    await act(async () => {
      await client.refetchQueries({ queryKey: ['status'] });
    });
    expect(await screen.findByText(/Não foi possível atualizar o status/)).toBeInTheDocument();
    expect(link()).toBe(before);
  });
});

describe('ocorrências recentes do painel', () => {
  const point = (hoursAgo: number, state: string) => ({
    timestamp: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
    state,
    cStat: null,
    latencyMs: 200,
  });
  /** A série que não pegou a queda do arquivo: ela coube entre dois pontos. */
  const upAllDay = {
    updatedAt: NOW.toISOString(),
    series: { 'NFe:MT': [point(3, 'OPERATIONAL'), point(2, 'OPERATIONAL')] },
  };
  const NONE = 'Nenhuma queda ou instabilidade nas últimas 72 horas.';
  const FAILED = 'Não foi possível carregar as ocorrências das últimas 72 horas.';

  it('saem do incidents.json, e não da série de um ponto por hora', async () => {
    serve({ 'status.json': status, 'history.json': upAllDay, 'incidents.json': archive });
    await open(<DashboardPage />);
    expect(await screen.findByText('NF-e fora do ar · SEFAZ-MT')).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
  });

  it('com o arquivo falhando, diz que não carregou em vez de "nenhuma queda"', async () => {
    serve({ 'status.json': status, 'history.json': upAllDay });
    await open(<DashboardPage />);
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
  });

  it('com o arquivo em formato inesperado, também', async () => {
    serve({ 'status.json': status, 'history.json': upAllDay, 'incidents.json': { v: 1 } });
    await open(<DashboardPage />);
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
  });

  it('sem o arquivo (404, o self-host), a série continua servindo', async () => {
    const series = { 'NFe:MT': [point(3, 'DOWN'), point(2, 'OPERATIONAL')] };
    serve({ 'status.json': status, 'history.json': { ...upAllDay, series } }, 404);
    await open(<DashboardPage />);
    expect(await screen.findByText('NF-e fora do ar · SEFAZ-MT')).toBeInTheDocument();
  });

  it('sem o arquivo e com a série falhando, não diz que nada caiu', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('status.json')) return new Response(JSON.stringify(status));
        return new Response('', { status: url.includes('incidents.json') ? 404 : 503 });
      })
    );
    await open(<DashboardPage />);
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
  });
});

describe('fonte ao vivo que aceita a conexão e não responde', () => {
  afterEach(() => vi.useRealTimers());

  it('passado o prazo, o status sai do arquivo estático', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        String(input).startsWith('https://worker.example')
          ? new Promise<Response>((_, reject) => {
              init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
            })
          : Promise.resolve(new Response(JSON.stringify(status), { status: 200 }))
      )
    );
    const hybrid = new HybridDataSource(
      new ApiDataSource('https://worker.example'),
      new StaticDataSource('/')
    );
    let result: StatusSnapshotDTO | undefined;
    void hybrid.getStatus().then((r) => (result = r));

    await vi.advanceTimersByTimeAsync(LIVE_TIMEOUT_MS - 1);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result?.services).toHaveLength(1);
    expect(LIVE_TIMEOUT_MS).toBeLessThanOrEqual(8_000);
  });
});
