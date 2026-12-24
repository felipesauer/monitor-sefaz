import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DocumentType, ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  IncidentArchiveDTO,
  ServiceStatusDTO,
  StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { UfPage } from '../src/pages/UfPage.js';

// O status vem pré-carregado no cache; o resto dos fetches nunca resolve.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

function service(document: ServiceStatusDTO['document']): ServiceStatusDTO {
  return {
    id: `${document}:SP`,
    document,
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: null,
    latencyMs: 240,
    error: null,
    checkedAt: '2026-11-11T00:00:00.000Z',
  };
}

describe('UfPage', () => {
  it('põe um card "sem leitura" no lugar do documento que a leitura não trouxe', () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const snapshot: StatusSnapshotDTO = {
      environment: 'production',
      generatedAt: new Date().toISOString(),
      services: [
        DocumentType.NFe,
        DocumentType.NFCe,
        DocumentType.CTe,
        DocumentType.MDFe,
        DocumentType.DCe,
      ].map(service),
    };
    client.setQueryData(['status'], snapshot);
    render(
      <QueryClientProvider client={client}>
        <UfPage uf="SP" />
      </QueryClientProvider>
    );
    // 5 cards reais; os documentos que a leitura não trouxe vão juntos numa linha só.
    const sp = screen.getByRole('region', { name: 'Documentos' });
    expect(within(sp).getAllByRole('button')).toHaveLength(5);
    expect(within(sp).getAllByRole('listitem')).toHaveLength(5);
    expect(within(sp).getByText('Sem leitura neste estado:')).toBeInTheDocument();
    expect(within(sp).queryByText('Carregando…')).toBeNull();
  });

  it('abre com o caminho do protótipo, o botão de alerta e os outros estados em bandeiras', () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const down: ServiceStatusDTO = {
      ...service(DocumentType.NFe),
      id: 'NFe:AM',
      uf: 'AM',
      authorizer: 'AM',
      state: 'DOWN',
    };
    client.setQueryData(['status'], {
      environment: 'production',
      generatedAt: new Date().toISOString(),
      services: [service(DocumentType.NFe), down],
    } satisfies StatusSnapshotDTO);
    render(
      <QueryClientProvider client={client}>
        <UfPage uf="SP" />
      </QueryClientProvider>
    );

    expect(screen.getByRole('navigation', { name: 'Caminho' })).toHaveTextContent(
      'Painel / Estados / São Paulo'
    );
    for (const link of within(screen.getByRole('navigation', { name: 'Caminho' })).getAllByRole(
      'link'
    )) {
      expect(link).toHaveClass('underline');
    }
    expect(screen.getByRole('link', { name: 'Alertar quando o SP cair' })).toHaveAttribute(
      'href',
      '#avisos'
    );
    expect(document.getElementById('avisos')).toContainElement(
      screen.getByRole('region', { name: /Avisos da SEFAZ-SP/ })
    );

    const outros = screen.getByRole('list', { name: 'Status da SEFAZ nos outros estados' });
    const chips = within(outros).getAllByRole('link');
    expect(chips).toHaveLength(26);
    expect(chips.map((a) => a.textContent)).not.toContain('SP');
    const am = within(outros).getByRole('link', { name: /AM/ });
    expect(am).toHaveAttribute('href', '/sefaz-am/');
    expect(am).toHaveAttribute('title', 'Status da SEFAZ-AM (Amazonas): Indisponível');
  });

  it('com poucas semanas de registro, não afirma 90 dias sem queda', () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(['incident-archive'], {
      v: 1,
      since: '2026-12-14T10:00:00.000Z',
      updatedAt: '2027-01-05T12:00:00.000Z',
      runs: [],
    } satisfies IncidentArchiveDTO);
    render(
      <QueryClientProvider client={client}>
        <UfPage uf="SP" />
      </QueryClientProvider>
    );
    expect(screen.getByText('Nenhuma desde 14/12')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma queda registrada desde 14/12 em São Paulo.')).toBeVisible();
    expect(document.body).not.toHaveTextContent('90 dias');
  });

  /** O item da NF-e em "O que fazer", que não depende do status. */
  const nfeAdvice = (uf: UF): string => {
    const client = new QueryClient();
    const { container, unmount } = render(
      <QueryClientProvider client={client}>
        <UfPage uf={uf} />
      </QueryClientProvider>
    );
    const item = [...container.querySelectorAll('#o-que-fazer li')].find((li) =>
      li.textContent?.includes('Na NF-e')
    );
    const text = item?.textContent?.replace(/\s+/g, ' ') ?? '';
    unmount();
    return text;
  };

  it('não recomenda EPEC na NF-e do PR nem da PB, e diz o que usar', () => {
    const pr = nfeAdvice('PR');
    expect(pr).toContain('O SVC-RS fica ativo por tempo indeterminado');
    expect(pr).toContain('emita por ele (tpEmis 7)');
    expect(pr).toContain(
      'O EPEC não é aceito no estado: a outra saída é o FS-DA (formulário de segurança).'
    );
    const pb = nfeAdvice('PB');
    expect(pb).toContain('a SEFAZ ativa a emissão pelo SVC-AN (tpEmis 6)');
    expect(pb).toContain(
      'a saída é o FS-DA (formulário de segurança): o EPEC não é aceito no estado.'
    );
    for (const text of [pr, pb]) expect(text).not.toContain('dá para emitir em EPEC');
  });

  it('nos outros estados o conselho não muda', () => {
    for (const uf of ALL_UFS.filter((u) => u !== 'PR' && u !== 'PB')) {
      expect(nfeAdvice(uf), uf).toContain(
        'Sem SVC ativo, dá para emitir em EPEC (registro prévio da nota) ou FS-DA (formulário de segurança).'
      );
    }
  });
});
