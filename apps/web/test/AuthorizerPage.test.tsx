import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  IncidentArchiveDTO,
  ServiceStatusDTO,
  StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { AuthorizerPage } from '../src/pages/AuthorizerPage.js';
import { authorizerContingency, authorizerCoverage } from '../src/lib/ufFacts.js';

// Os dados vêm pré-carregados no cache; o resto dos fetches nunca resolve.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

function service(
  document: ServiceStatusDTO['document'],
  uf: string,
  authorizer: string,
  state: ServiceStatusDTO['state'] = 'OPERATIONAL'
): ServiceStatusDTO {
  return {
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer,
    environment: 'production',
    state,
    cStat: 107,
    xMotivo: null,
    latencyMs: 800,
    error: null,
    checkedAt: '2026-12-16T12:00:00.000Z',
  } as ServiceStatusDTO;
}

function renderPage(
  code: 'SVRS' | 'SVAN' | 'SVSP',
  services: ServiceStatusDTO[],
  archive?: IncidentArchiveDTO,
  generatedAt = new Date().toISOString()
) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['status'], {
    environment: 'production',
    generatedAt,
    services,
  } satisfies StatusSnapshotDTO);
  if (archive) client.setQueryData(['incident-archive'], archive);
  return render(
    <QueryClientProvider client={client}>
      <AuthorizerPage code={code} />
    </QueryClientProvider>
  );
}

describe('o que cada ambiente virtual autoriza', () => {
  it('o SVSP só tem o CT-e de AP, PE e RR, e o SVAN só a NF-e do MA', () => {
    expect(authorizerCoverage('SVSP')).toEqual([{ document: 'CTe', ufs: ['AP', 'PE', 'RR'] }]);
    expect(authorizerCoverage('SVAN')).toEqual([{ document: 'NFe', ufs: ['MA'] }]);
  });

  it('o SVRS atende os oito documentos', () => {
    expect(authorizerCoverage('SVRS').map((c) => c.document)).toEqual([
      'NFe',
      'NFCe',
      'CTe',
      'MDFe',
      'DCe',
      'BPe',
      'NFCom',
      'NF3e',
    ]);
  });

  it('agrupa os estados pelo SVC da contingência', () => {
    expect(authorizerContingency('SVAN', DocumentType.NFe)).toEqual([
      { svc: 'SVCRS', ufs: ['MA'] },
    ]);
    expect(authorizerContingency('SVRS', DocumentType.NFe).map((g) => g.svc)).toEqual(['SVCAN']);
    expect(authorizerContingency('SVRS', DocumentType.MDFe)).toEqual([]);
  });
});

describe('AuthorizerPage', () => {
  it('mostra o pior estado agora, quem está com problema e os estados em selos', () => {
    renderPage('SVSP', [
      service(DocumentType.CTe, 'AP', 'SVSP'),
      service(DocumentType.CTe, 'PE', 'SVSP', 'SLOWDOWN'),
      service(DocumentType.CTe, 'RR', 'SVSP'),
      service(DocumentType.NFe, 'SP', 'SP', 'DOWN'),
    ]);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'SVSP fora do ar? Status da Sefaz Virtual de São Paulo'
    );
    expect(
      screen.getByText(/de 3 estados que não têm autorizador próprio nesse documento/)
    ).toHaveTextContent('todos esses estados ficam sem o documento ao mesmo tempo');
    // O link do caminho fica sublinhado: no topo escuro a cor sozinha não o separa do texto.
    const caminho = screen.getByRole('navigation', { name: 'Caminho' });
    expect(within(caminho).getByRole('link', { name: 'Painel' })).toHaveClass('underline');
    const agora = screen.getByRole('region', { name: 'Agora, por documento' });
    expect(within(agora).getByText('CT-e')).toBeInTheDocument();
    expect(within(agora).getByText('Instável')).toBeInTheDocument();
    expect(within(agora).getByText(/com problema: PE/)).toBeInTheDocument();
    expect(screen.getByText('1 de 3 serviços com problema')).toBeInTheDocument();

    const chips = screen.getByRole('list', { name: 'Estados com CT-e no SVSP' });
    expect(
      within(chips)
        .getAllByRole('link')
        .map((a) => a.textContent)
    ).toEqual(['AP', 'PE: instável', 'RR']);
    expect(within(chips).getByRole('link', { name: /PE/ })).toHaveAttribute(
      'title',
      'Status da SEFAZ-PE (Pernambuco): Instável'
    );
  });

  it('com a coleta parada, diz a idade da leitura e não a chama de agora', () => {
    renderPage(
      'SVSP',
      [service(DocumentType.CTe, 'AP', 'SVSP', 'DOWN')],
      undefined,
      new Date(Date.now() - 5 * 3_600_000).toISOString()
    );
    expect(screen.getByText(/Sem coleta nova há 5 h/)).toBeInTheDocument();
    expect(screen.getByText('Na última leitura', { selector: 'dt' })).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Na última leitura, por documento' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Agora', { selector: 'dt' })).toBeNull();
  });

  it('lista as quedas só deste autorizador e leva aos outros ambientes virtuais', () => {
    const archive: IncidentArchiveDTO = {
      v: 1,
      since: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-12-16T12:00:00.000Z',
      runs: [
        {
          id: 'NFe:MA',
          authorizer: 'SVAN',
          state: 'DOWN',
          start: '2026-12-10T13:00:00.000Z',
          end: '2026-12-10T13:40:00.000Z',
        },
        {
          id: 'NFe:AC',
          authorizer: 'SVRS',
          state: 'DOWN',
          start: '2026-12-11T13:00:00.000Z',
          end: '2026-12-11T13:20:00.000Z',
        },
      ],
    };
    renderPage('SVAN', [service(DocumentType.NFe, 'MA', 'SVAN')], archive);
    const quedas = screen.getByRole('heading', { name: 'Últimas quedas do SVAN' }).parentElement!;
    expect(within(quedas).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('O único serviço está no ar')).toBeInTheDocument();
    expect(screen.getByText(/NF-e de MA:/)).toBeInTheDocument();
    expect(
      screen.getByText(/de 1 estado que não tem autorizador próprio nesse documento/)
    ).toHaveTextContent('Quando ele cai, esse estado fica sem o documento.');
    const outros = screen.getByRole('heading', {
      name: 'Os outros ambientes virtuais',
    }).parentElement!;
    expect(within(outros).getByRole('link', { name: /SVRS/ })).toHaveAttribute('href', '/svrs/');
    expect(within(outros).getByRole('link', { name: /SVSP/ })).toHaveAttribute('href', '/svsp/');
  });

  it('com poucas semanas de registro, não afirma 90 dias sem queda', () => {
    renderPage('SVAN', [service(DocumentType.NFe, 'MA', 'SVAN')], {
      v: 1,
      since: '2026-12-14T10:00:00.000Z',
      updatedAt: '2027-01-05T12:00:00.000Z',
      runs: [],
    });
    expect(screen.getByText('Quedas desde 14/12')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma queda do SVAN registrada desde 14/12.')).toBeVisible();
    expect(document.body).not.toHaveTextContent('90 dias');
  });
});
