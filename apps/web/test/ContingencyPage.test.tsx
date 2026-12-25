import { DocumentType } from '@monitor-sefaz/catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  DetailSnapshotDTO,
  HistoryPointDTO,
  ServiceStatusDTO,
  StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { ContingencyPage } from '../src/pages/ContingencyPage.js';

const NEVER = () => vi.fn(() => new Promise<Response>(() => {}));
vi.stubGlobal('fetch', NEVER());

afterEach(() => {
  vi.stubGlobal('fetch', NEVER());
  // Os filtros ficam no endereço: sem isto, passam de um teste para o outro.
  window.history.replaceState(null, '', '/');
});

function service(
  document: ServiceStatusDTO['document'],
  uf: string,
  state: ServiceStatusDTO['state'] = 'OPERATIONAL'
): ServiceStatusDTO {
  return {
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: 107,
    xMotivo: null,
    latencyMs: 240,
    error: null,
    checkedAt: new Date().toISOString(),
  };
}

function point(minutesAgo: number, state: HistoryPointDTO['state']): HistoryPointDTO {
  return {
    timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    state,
    cStat: 107,
    latencyMs: 200,
  };
}

const details: DetailSnapshotDTO = {
  generatedAt: new Date().toISOString(),
  authorizers: [
    {
      document: DocumentType.NFe,
      authorizer: 'SVCAN',
      environment: 'production',
      source: 'availability',
      ufs: [],
      operations: [
        { operation: 'Autorização4', state: 'OPERATIONAL', cStat: null },
        { operation: 'RetAutorização4', state: 'SLOWDOWN', cStat: null },
      ],
    },
  ],
};

function renderPage(seed: {
  status?: StatusSnapshotDTO;
  series?: Record<string, HistoryPointDTO[]>;
  details?: DetailSnapshotDTO;
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  if (seed.status) client.setQueryData(['status'], seed.status);
  if (seed.series) client.setQueryData(['history-series'], seed.series);
  if (seed.details) client.setQueryData(['details'], seed.details);
  return render(
    <QueryClientProvider client={client}>
      <ContingencyPage />
    </QueryClientProvider>
  );
}

const now = (services: ServiceStatusDTO[]): StatusSnapshotDTO => ({
  environment: 'production',
  generatedAt: new Date().toISOString(),
  services,
});

const choose = (label: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

const kpi = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!;

describe('ContingencyPage', () => {
  it('junta num cartão os documentos de um estado em contingência, com o começo pelo histórico', () => {
    renderPage({
      status: now([
        service(DocumentType.NFe, 'MT', 'CONTINGENCY'),
        service(DocumentType.CTe, 'MT', 'CONTINGENCY'),
        service(DocumentType.NFe, 'SP'),
      ]),
      series: {
        'NFe:MT': [point(90, 'OPERATIONAL'), point(60, 'CONTINGENCY'), point(5, 'CONTINGENCY')],
        'CTe:MT': [point(30, 'CONTINGENCY')],
      },
      details,
    });

    expect(kpi('Em contingência agora')).toHaveTextContent('2 serviços');
    expect(kpi('Em contingência agora')).toHaveTextContent('Em MT');
    const card = screen.getByRole('link', { name: /Mato Grosso · NF-e e CT-e/ });
    expect(card).toHaveAttribute('href', '/sefaz-mt/');
    expect(card).toHaveTextContent(/Autorizando pelo SVC-RS desde/);
    // O mais antigo dos dois começos: a NF-e, há 1 hora.
    expect(card).toHaveTextContent(/há 1\s?h/);
  });

  it('num documento sem SVC, não diz quem está autorizando', () => {
    renderPage({ status: now([service(DocumentType.MDFe, 'MT', 'CONTINGENCY')]) });
    const card = screen.getByRole('link', { name: /Mato Grosso · MDF-e/ });
    expect(card).toHaveTextContent('Em contingência');
    expect(card).not.toHaveTextContent('Autorizando');
  });

  it('sem contingência, diz que nenhum serviço está nela e conta os últimos 3 dias', () => {
    renderPage({
      status: now([service(DocumentType.NFe, 'SP'), service(DocumentType.NFe, 'MT')]),
      series: { 'NFe:MT': [point(3000, 'CONTINGENCY'), point(10, 'OPERATIONAL')] },
    });
    expect(kpi('Em contingência agora')).toHaveTextContent('Nenhum');
    expect(kpi('Em contingência agora')).toHaveTextContent('1 esteve nos últimos 3 dias');
    expect(
      screen.getByText(/Nenhum serviço\s+está em contingência na última leitura/)
    ).toBeInTheDocument();
  });

  it('mostra o estado de cada SVC pelo details.json e "Sem leitura agora" sem ele', () => {
    renderPage({ status: now([service(DocumentType.NFe, 'SP')]), details });
    const nfe = screen
      .getByRole('heading', { name: 'Para qual SVC vai a NF-e de cada estado' })
      .closest('section')!;
    const an = within(nfe).getByRole('heading', { name: 'SVC-AN' }).parentElement!;
    expect(an).toHaveTextContent('Instável');
    const cte = screen
      .getByRole('heading', { name: 'Para qual SVC vai o CT-e de cada estado' })
      .closest('section')!;
    for (const h of within(cte).getAllByRole('heading', { level: 3 })) {
      expect(h.parentElement).toHaveTextContent('Sem leitura agora');
    }
  });

  it('no papel a matriz não é cortada, e as bolinhas dos estados continuam', () => {
    renderPage({ status: now([service(DocumentType.NF3e, 'SP', 'DOWN')]) });
    const table = screen.getByRole('table');
    expect(table).toHaveClass('print-compact');
    expect(table.parentElement).toHaveClass('print:overflow-visible');
    expect(within(table).getByText('Fora').firstElementChild).toHaveClass('color-mark');
  });

  it('a matriz mostra o estado de cada célula e os filtros recortam tudo', () => {
    renderPage({
      status: now([
        service(DocumentType.NFe, 'SP', 'DOWN'),
        service(DocumentType.CTe, 'SP'),
        service(DocumentType.NFe, 'MT'),
      ]),
    });
    const table = screen.getByRole('table');
    const sp = within(table).getByRole('row', { name: /São Paulo/ });
    expect(sp).toHaveTextContent('Fora');
    expect(sp).toHaveTextContent('Normal');
    expect(within(table).getAllByRole('row')).toHaveLength(28);

    choose('Estado', 'São Paulo (SP)');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
    expect(
      screen.getByText(/Nenhum serviço do filtro\s+está em contingência na última leitura/)
    ).toBeInTheDocument();

    choose('Documento', 'MDF-e');
    expect(screen.queryByRole('heading', { name: /Para qual SVC vai/ })).toBeNull();
    const header = within(screen.getByRole('table')).getAllByRole('columnheader');
    expect(header.map((h) => h.textContent)).toEqual(['Estado', 'MDF-e']);
  });

  it('avisa quando o status não carrega', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('rede')))
    );
    renderPage({});
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar o status.')
    );
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled();
    expect(kpi('Em contingência agora')).toHaveTextContent('n/d');
    // Sem leitura, não dá para afirmar que está tudo normal nem que não houve ativação.
    expect(kpi('Em contingência agora')).not.toHaveTextContent('Todos no modo normal');
    expect(kpi('Última ativação')).not.toHaveTextContent('Nenhuma');
  });

  it('a contingência mais velha que o histórico diz "há mais de 3 dias", sem inventar a hora', () => {
    const status = now([service(DocumentType.NFe, 'PE', 'CONTINGENCY')]);
    const hours = (from: number) =>
      Array.from({ length: from + 1 }, (_, i) => point((from - i) * 60 + 1, 'CONTINGENCY'));
    renderPage({ status, series: { 'NFe:PE': hours(72) } });
    const card = screen.getByRole('link', { name: /Pernambuco · NF-e/ });
    expect(card).toHaveTextContent('há mais de 3 dias');
    expect(card).not.toHaveTextContent('desde');
    expect(screen.getByText('Há mais de 3 dias')).toBeInTheDocument();
  });

  it('a que começou ontem traz o dia junto da hora', () => {
    const status = now([service(DocumentType.NFe, 'PE', 'CONTINGENCY')]);
    renderPage({
      status,
      series: { 'NFe:PE': [point(1600, 'OPERATIONAL'), point(1500, 'CONTINGENCY')] },
    });
    expect(screen.getByRole('link', { name: /Pernambuco · NF-e/ })).toHaveTextContent(
      /desde \d{2}\/\d{2} \d{2}:\d{2}.*há 25 h/
    );
  });

  it('no celular o estado fica fixo ao rolar a matriz de lado, só com a sigla à vista', () => {
    renderPage({ status: now([service(DocumentType.CTe, 'SP', 'DOWN')]) });
    const table = within(screen.getByRole('table'));
    const corner = table.getByRole('columnheader', { name: 'Estado' });
    const sp = table.getByRole('rowheader', { name: /São Paulo/ });
    // Com fundo, para as outras colunas não aparecerem por baixo.
    expect(corner).toHaveClass('sticky', 'left-0', 'bg-[var(--surface-2)]');
    expect(sp).toHaveClass('sticky', 'left-0', 'bg-[var(--surface)]');
    // No papel nada rola, e a coluna fixa cobriria o fio entre as linhas.
    for (const cell of [corner, sp]) expect(cell).toHaveClass('print:static');
    expect(within(sp).getByText('São Paulo')).toHaveClass('max-sm:sr-only');
    expect(within(sp).getByText('SP')).toHaveClass('sm:hidden');
  });

  it('diz 3 dias, que é o que o histórico guarda', () => {
    renderPage({
      status: now([service(DocumentType.NFe, 'PE')]),
      series: { 'NFe:PE': [point(60, 'OPERATIONAL')] },
    });
    expect(screen.getByText('Nenhum nos últimos 3 dias')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma nos últimos 3 dias')).toBeInTheDocument();
    expect(screen.queryByText(/7 dias/)).toBeNull();
  });
});
