import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { IncidentArchiveDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { ApiDataSource, LIVE_TIMEOUT_MS } from '../src/api/ApiDataSource.js';
import { HybridDataSource } from '../src/api/HybridDataSource.js';
import { StaticDataSource } from '../src/api/StaticDataSource.js';
import { DashboardPage } from '../src/pages/DashboardPage.js';
import { IncidentsPage } from '../src/pages/IncidentsPage.js';
import { NewsPage } from '../src/pages/NewsPage.js';
import { RankingPage } from '../src/pages/RankingPage.js';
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
      document: 'NFe',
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

const kpi = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!;

afterEach(() => vi.unstubAllGlobals());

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

  it('a página do estado não afirma que não houve queda', async () => {
    serve({ 'status.json': status });
    await open(<UfPage uf="MT" />);
    expect(await screen.findByText(/Não foi possível carregar as ocorrências/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Nenhuma queda registrada');
    expect(kpi('Última queda')).toHaveTextContent('n/d');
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
