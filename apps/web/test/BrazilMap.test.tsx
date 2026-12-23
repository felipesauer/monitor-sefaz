import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DocumentType } from '@monitor-sefaz/catalog';

vi.mock('../src/hooks/useHydrated.js', () => ({ useHydrated: () => true }));

const { BrazilMap, placeCard } = await import('../src/components/BrazilMap.js');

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
        { uf: 'AC', state: 'ERROR' },
      ]}
      docFilter="ALL"
      onDocFilter={() => {}}
      services={[svc('NFe', 'MT'), svc('NFe', 'BA', 'DOWN'), svc('NFe', 'AC', 'ERROR')]}
      documents={[DocumentType.NFe]}
    />
  );
}

describe('BrazilMap', () => {
  it('cada estado diz no nome do link o que está fora do ar', () => {
    renderMap();
    expect(screen.getByRole('link', { name: 'Mato Grosso, tudo no ar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bahia: NF-e fora do ar' })).toBeInTheDocument();
    // Sem leitura não é problema, e também não é "tudo no ar".
    expect(
      screen.getByRole('link', { name: 'Acre, com documento sem leitura' })
    ).toBeInTheDocument();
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

describe('placeCard', () => {
  it('centra no estado e abre embaixo quando cabe', () => {
    expect(placeCard({ x: 50, y: 20, above: false }, 400, 400, 200, 100)).toEqual({
      left: 100,
      top: 94,
    });
  });

  it('abre em cima quando embaixo não cabe', () => {
    expect(placeCard({ x: 50, y: 70, above: false }, 400, 400, 200, 150)).toEqual({
      left: 100,
      top: 116,
    });
  });

  it('nunca sai do quadro, nem num mapa pequeno', () => {
    const pos = placeCard({ x: 95, y: 50, above: false }, 300, 280, 272, 230);
    expect(pos.left).toBe(28);
    expect(pos.top).toBeGreaterThanOrEqual(0);
    expect(pos.top + 230).toBeLessThanOrEqual(280);
  });
});
