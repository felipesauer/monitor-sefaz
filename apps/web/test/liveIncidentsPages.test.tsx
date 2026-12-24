import { DocumentType } from '@monitor-sefaz/catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type {
  IncidentArchiveDTO,
  ServiceStatusDTO,
  StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { UfPage } from '../src/pages/UfPage.js';
import { AuthorizerPage } from '../src/pages/AuthorizerPage.js';
import { BpePage } from '../src/pages/BpePage.js';
import { IncidentsPage } from '../src/pages/IncidentsPage.js';

vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

const NOW_MS = Date.now();
const iso = (offsetMin: number) => new Date(NOW_MS + offsetMin * 60_000).toISOString();

const staleByFiveMinutes: IncidentArchiveDTO = {
  v: 1,
  since: iso(-7 * 24 * 60),
  updatedAt: iso(-5),
  runs: [],
};

function downService(
  document: ServiceStatusDTO['document'],
  uf: string,
  authorizer: string
): ServiceStatusDTO {
  return {
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer,
    environment: 'production',
    state: 'DOWN',
    cStat: null,
    xMotivo: null,
    latencyMs: 0,
    error: null,
    checkedAt: iso(0),
  };
}

function renderWithCache(page: ReactNode, services: ServiceStatusDTO[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['status'], {
    environment: 'production',
    generatedAt: iso(0),
    services,
  } satisfies StatusSnapshotDTO);
  client.setQueryData(['incident-archive'], staleByFiveMinutes);
  return render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}

describe('queda nova no status ao vivo aparece antes do incidents.json alcançar', () => {
  it('na página do estado (UfPage)', () => {
    renderWithCache(<UfPage uf="MT" />, [downService(DocumentType.NFe, 'MT', 'MT')]);
    const section = screen.getByRole('heading', {
      name: 'Últimas ocorrências de Mato Grosso',
    }).parentElement!;
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
    expect(within(section).getByText('NF-e · SEFAZ-MT')).toBeInTheDocument();
    expect(within(section).getByText(/em andamento/)).toBeInTheDocument();
  });

  it('na página do autorizador (AuthorizerPage)', () => {
    renderWithCache(<AuthorizerPage code="SVAN" />, [downService(DocumentType.NFe, 'MA', 'SVAN')]);
    const section = screen.getByRole('heading', { name: 'Últimas quedas do SVAN' }).parentElement!;
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
    expect(within(section).getByText('NF-e · SVAN')).toBeInTheDocument();
    expect(within(section).getByText(/em andamento/)).toBeInTheDocument();
    expect(screen.getByText(/^Quedas desde /, { selector: 'dt' }).parentElement).toHaveTextContent(
      '1'
    );
  });

  it('na página do BP-e (BpePage)', () => {
    renderWithCache(<BpePage />, [downService(DocumentType.BPe, 'SP', 'SP')]);
    const section = screen.getByRole('region', { name: /^Falhas / });
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
    expect(within(section).getByText('BP-e · SEFAZ-SP')).toBeInTheDocument();
    expect(within(section).getByText(/em andamento/)).toBeInTheDocument();
  });

  it('na página de Ocorrências (IncidentsPage)', () => {
    renderWithCache(<IncidentsPage />, [downService(DocumentType.NFe, 'MT', 'MT')]);
    expect(screen.getByRole('heading', { name: '1 ocorrência no período' })).toBeInTheDocument();
    expect(screen.getByText('1 em andamento agora')).toBeInTheDocument();
    expect(screen.getByText('NF-e · SEFAZ-MT')).toBeInTheDocument();
  });
});
