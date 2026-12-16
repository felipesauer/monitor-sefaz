import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DOCUMENTS } from '../src/lib/ufFacts.js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ServiceStatusDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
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
      services: (['NFe', 'NFCe', 'CTe', 'MDFe', 'DCe'] as const).map(service),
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
    const down = { ...service('NFe'), id: 'NFe:AM', uf: 'AM', authorizer: 'AM', state: 'DOWN' };
    client.setQueryData(['status'], {
      environment: 'production',
      generatedAt: new Date().toISOString(),
      services: [service('NFe'), down],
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
});
