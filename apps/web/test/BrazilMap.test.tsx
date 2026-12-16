import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DocumentType } from '@monitor-sefaz/catalog';

vi.mock('../src/hooks/useHydrated.js', () => ({ useHydrated: () => true }));

const { BrazilMap } = await import('../src/components/BrazilMap.js');

const svc = (document: string, uf: string, state = 'OPERATIONAL') =>
  ({
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 40,
    error: null,
  }) as never;

function renderMap() {
  return render(
    <BrazilMap
      ufStates={[
        { uf: 'MT', state: 'OPERATIONAL' },
        { uf: 'BA', state: 'DOWN' },
      ]}
      docFilter="ALL"
      onDocFilter={() => {}}
      services={[svc('NFe', 'MT'), svc('NFe', 'BA', 'DOWN')]}
      documents={[DocumentType.NFe]}
    />
  );
}

describe('BrazilMap', () => {
  it('cada estado diz no nome do link o que está fora do ar', () => {
    renderMap();
    expect(screen.getByRole('link', { name: 'Mato Grosso, tudo no ar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bahia: NF-e fora do ar' })).toBeInTheDocument();
  });

  it('abre o cartão flutuante no estado em foco, sem trocar a coluna ao lado', () => {
    renderMap();
    expect(screen.queryByTestId('map-card')).toBeNull();
    expect(screen.getByText('Atenção agora')).toBeInTheDocument();

    const ba = screen.getByRole('link', { name: /^Bahia/ });
    act(() => {
      fireEvent.mouseEnter(ba);
    });
    const card = screen.getByTestId('map-card');
    expect(card).toHaveAttribute('data-shown', 'true');
    expect(card).toHaveTextContent('Bahia');
    // A coluna ao lado continua a mesma: o cartão não empurra nada.
    expect(screen.getByText('Atenção agora')).toBeInTheDocument();

    act(() => {
      fireEvent.mouseLeave(ba.closest('svg')!);
    });
    expect(screen.getByTestId('map-card')).toHaveAttribute('data-shown', 'false');
  });

  it('não usa a dica nativa do navegador (o <title>) nos estados', () => {
    const { container } = renderMap();
    expect(container.querySelector('path title')).toBeNull();
  });
});
