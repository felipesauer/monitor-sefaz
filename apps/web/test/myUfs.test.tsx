import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { DashboardPage } from '../src/pages/DashboardPage.js';

vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

const service = (uf: string, state: ServiceStatusDTO['state'] = 'OPERATIONAL') =>
  ({
    id: `NFe:${uf}`,
    document: 'NFe',
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 240,
    error: null,
    checkedAt: '2026-11-11T00:00:00.000Z',
  }) as ServiceStatusDTO;

async function open(address: string) {
  window.history.replaceState(null, '', address);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['status'], {
    environment: 'production',
    generatedAt: '2026-11-11T00:00:00.000Z',
    services: [service('SP'), service('MG'), service('BA', 'DOWN')],
  });
  client.setQueryData(['history-series'], {});
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <DashboardPage />
      </QueryClientProvider>
    );
  });
}

/** Os estados da grade "Todos os estados". */
const gridUfs = () =>
  [...document.querySelectorAll('li.uf-card-deferred img')].map((img) =>
    /flags\/(\w+)\.png/.exec(img.getAttribute('src')!)![1]!.toUpperCase()
  );

describe('Meus estados', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('o endereço mostra só os estados pedidos, e a sigla que não existe é ignorada', async () => {
    await open('/?ufs=sp,XX,mg,SP');
    expect(gridUfs()).toEqual(['MG', 'SP']);
    expect(screen.getByText(/Mostrando só MG e SP/)).toHaveTextContent('são do país todo');
  });

  it('sem nenhuma sigla que exista, mostra todos', async () => {
    await open('/?ufs=XX');
    expect(gridUfs()).toHaveLength(27);
    expect(screen.queryByText(/Mostrando só/)).toBeNull();
  });

  it('marcar e desmarcar muda a lista e o endereço', async () => {
    await open('/');
    fireEvent.click(screen.getByText('Meus estados'));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'São Paulo (SP)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bahia (BA)' }));
    expect(gridUfs()).toEqual(['BA', 'SP']);
    expect(screen.getByRole('heading', { name: 'Meus estados' })).toBeInTheDocument();
    expect(window.location.search).toBe('?ufs=BA,SP');

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar todos os estados' }));
    expect(gridUfs()).toHaveLength(27);
    expect(window.location.search).toBe('');
  });

  it('a lista abre com os escolhidos primeiro e fecha com Esc', async () => {
    await open('/?ufs=SP');
    const picker = screen.getByText('Meus estados (1)');
    fireEvent.click(picker);
    const options = await screen.findAllByRole('checkbox');
    expect(options[0]).toBeChecked();
    expect(options).toHaveLength(27);
    fireEvent.keyDown(options[0]!, { key: 'Escape' });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(picker).toHaveFocus();
  });

  it('"Só com problema" não diz que o país está bem quando a queda é de outro estado', async () => {
    await open('/?ufs=SP');
    fireEvent.click(screen.getByRole('button', { name: 'Só com problema' }));
    expect(
      screen.getByText('Nenhum dos estados escolhidos com problema agora.')
    ).toBeInTheDocument();
  });

  it('vale no modo TV, junto com a lista compacta', async () => {
    await open('/?ufs=SP#tv');
    expect(document.getElementById('uf-SP')).not.toBeNull();
    expect(document.getElementById('uf-MG')).toBeNull();
    expect(screen.getByText(/Mostrando só SP/)).toBeInTheDocument();
    expect(screen.queryByText('Meus estados')).toBeNull();
  });

  it('a lista compacta fica no endereço', async () => {
    await open('/?ver=compacta');
    expect(screen.getByRole('button', { name: 'Lista compacta' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Estados' }));
    expect(window.location.search).toBe('');
  });
});
