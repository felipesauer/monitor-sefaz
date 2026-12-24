import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { IncidentList } from '../src/components/IncidentList.js';
import type { Incident } from '../src/lib/incidents.js';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const incidents: Incident[] = Array.from({ length: 5 }, (_, i) => ({
  document: 'NFE',
  authorizer: 'SP',
  ufs: ['SP'],
  state: 'DOWN',
  start: NOW - (i + 1) * 3_600_000,
  end: NOW - (i + 1) * 3_600_000 + 600_000,
}));

describe('IncidentList', () => {
  it('sem onMore, avisa quantas ficaram de fora', () => {
    render(<IncidentList incidents={incidents} showService now={NOW} emptyText="" limit={3} />);
    expect(screen.getByText('Mais 2 ocorrências no período.')).toBeTruthy();
  });

  it('com onMore, mostra o botão Carregar mais e chama ao clicar', () => {
    const onMore = vi.fn();
    render(
      <IncidentList
        incidents={incidents}
        showService
        now={NOW}
        emptyText=""
        limit={3}
        onMore={onMore}
      />
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }));
    expect(onMore).toHaveBeenCalledOnce();
  });

  it('com recordLinks, cada linha leva ao registro da ocorrência', () => {
    const { rerender } = render(
      <IncidentList incidents={incidents} showService now={NOW} emptyText="" />
    );
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<IncidentList incidents={incidents} showService recordLinks now={NOW} emptyText="" />);
    expect(
      screen.getByRole('link', {
        name: 'Ver registro de NFE · SEFAZ-SP, 16/12/2026 às 08:00',
      })
    ).toHaveAttribute('href', '/ocorrencia/#NFE-SP-20261216T1100Z');
  });

  it('com a leitura velha, a ocorrência aberta não é dada como a de agora', () => {
    const open: Incident[] = [{ ...incidents[0]!, end: null }];
    const { rerender } = render(<IncidentList incidents={open} now={NOW} emptyText="" />);
    expect(screen.getByText('Indisponível agora')).toBeInTheDocument();
    expect(screen.getByText(/em andamento há 1 h/)).toBeInTheDocument();
    rerender(<IncidentList incidents={open} now={NOW} stale emptyText="" />);
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
    expect(screen.getByText(/sem voltar até a última leitura \(1 h\)/)).toBeInTheDocument();
  });

  it('a que terminou por falta de leitura diz "sem leitura desde", e não a hora da volta', () => {
    const { start, end } = incidents[0]!;
    const unread: Incident[] = [{ ...incidents[0]!, lastReadAt: end! }];
    const { rerender } = render(<IncidentList incidents={unread} now={NOW} emptyText="" />);
    expect(
      screen.getByText('Desde 08:00, sem leitura desde 08:10 · 10 min até essa leitura')
    ).toBeInTheDocument();
    expect(screen.queryByText(/às 08:10/)).toBeNull();
    // De um dia para o outro, o início leva a data.
    const overnight = [{ ...unread[0]!, start: start - 12 * 3_600_000 }];
    rerender(<IncidentList incidents={overnight} now={NOW} emptyText="" />);
    expect(screen.getByText(/^Desde 15\/12 20:00, sem leitura desde 08:10/)).toBeInTheDocument();
  });

  it('sem nada de fora, não mostra o botão', () => {
    render(
      <IncidentList incidents={incidents} now={NOW} emptyText="" limit={10} onMore={() => {}} />
    );
    expect(screen.queryByRole('button', { name: /Carregar mais/ })).toBeNull();
  });
});
