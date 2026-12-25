import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { RankingPage } from '../src/pages/RankingPage.js';
import { colorOnly, unmarked } from './colorOnly.js';

// A disponibilidade vem pré-carregada no cache; o resto dos fetches nunca resolve.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

function renderPage(day: UptimeDailyDTO['days'][string]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['uptime-daily'], {
    v: 1,
    updatedAt: '2026-12-15T12:00:00.000Z',
    days: { '2026-12-01': day },
  } satisfies UptimeDailyDTO);
  render(
    <QueryClientProvider client={client}>
      <RankingPage />
    </QueryClientProvider>
  );
}

const kpi = (label: string) => screen.getByText(label).parentElement!;

describe('RankingPage', () => {
  it('com empate no primeiro lugar, divide a posição e conta os empatados no destaque', () => {
    renderPage({ 'NFe:AC': [288, 288], 'NFe:TO': [288, 288], 'NFe:MT': [144, 288] });
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([
      '1',
      '1',
      '3',
    ]);
    expect(kpi('Mais disponível')).toHaveTextContent('2 estados empatados');
    expect(kpi('Mais disponível')).toHaveTextContent('100,00% no mês');
    expect(kpi('Menos disponível')).toHaveTextContent('Mato Grosso');
  });

  it('com todos empatados, não aponta um menos disponível', () => {
    renderPage({ 'NFe:SP': [288, 288], 'NFe:MT': [288, 288] });
    expect(kpi('Mais disponível')).toHaveTextContent('2 estados empatados');
    expect(kpi('Menos disponível')).toHaveTextContent('Nenhum: todos empataram');
  });

  it('a coluna do estado fica fixa quando a tabela rola de lado', () => {
    renderPage({ 'NFe:SP': [288, 288] });
    const table = within(screen.getByRole('table'));
    const cells = [
      table.getByRole('columnheader', { name: 'Estado' }),
      table.getByRole('rowheader', { name: /São Paulo/ }),
    ];
    // Com fundo, para as outras colunas não aparecerem por baixo.
    for (const cell of cells) expect(cell).toHaveClass('sticky', 'left-0', 'bg-[var(--surface)]');
    // No papel nada rola, e a coluna fixa cobriria o fio entre as linhas.
    for (const cell of cells) expect(cell).toHaveClass('print:static');
  });

  it('as barras e os quadradinhos continuam no papel e no alto contraste', () => {
    renderPage({ 'NFe:SP': [288, 288], 'NFe:MT': [144, 288] });
    const page = document.querySelector('main')!;
    expect(colorOnly(page).length).toBeGreaterThan(0);
    expect(unmarked(page)).toEqual([]);
  });

  it('sem empate, segue com o nome do estado', () => {
    renderPage({ 'NFe:SP': [288, 288], 'NFe:MT': [144, 288] });
    expect(kpi('Mais disponível')).toHaveTextContent('São Paulo');
    expect(kpi('Menos disponível')).toHaveTextContent('Mato Grosso');
  });
});
