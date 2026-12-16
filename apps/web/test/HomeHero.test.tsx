import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ServiceStatusDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import { HomeHero } from '../src/components/HomeHero.js';

const summary = (over: Partial<SummaryDTO>): SummaryDTO =>
  ({
    total: 216,
    operational: 216,
    failing: 0,
    availability: 100,
    avgLatencyMs: 850,
    ...over,
  }) as SummaryDTO;

const down: ServiceStatusDTO = {
  id: 'NFe:AM',
  document: 'NFe',
  uf: 'AM',
  authorizer: 'AM',
  environment: 'production',
  state: 'DOWN',
  cStat: 109,
  xMotivo: null,
  latencyMs: null,
  error: null,
  checkedAt: '2026-12-15T00:00:00.000Z',
};

describe('HomeHero', () => {
  it('diz que está tudo no ar e mostra os quatro números', () => {
    render(<HomeHero summary={summary({})} refreshIntervalMs={300_000} />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Todos os serviços da SEFAZ estão operando' })
    ).toBeInTheDocument();
    expect(screen.getByText('Serviços no ar').nextSibling).toHaveTextContent('216 / 216');
    expect(screen.getByText('Tempo médio de acesso').nextSibling).toHaveTextContent('850 ms');
    expect(screen.getByText('Com problema agora').nextSibling).toHaveTextContent('0');
  });

  it('conta os serviços com problema e diz quais são', () => {
    render(
      <HomeHero
        summary={summary({ operational: 215, failing: 1, availability: 99.5 })}
        services={[down]}
        refreshIntervalMs={300_000}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Operação parcial: 1 serviço com problema' })
    ).toBeInTheDocument();
    expect(screen.getByText('NF-e/AM')).toBeInTheDocument();
  });

  it('enquanto carrega, guarda o lugar com o mesmo desenho', () => {
    render(<HomeHero refreshIntervalMs={300_000} />);
    expect(
      screen.getByRole('heading', { name: 'Lendo o status ao vivo da SEFAZ' })
    ).toBeInTheDocument();
    const kpi = screen.getByText('Disponibilidade agora').nextSibling;
    expect(kpi).toHaveTextContent('Carregando…');
    expect(kpi).not.toHaveTextContent('n/d');
  });

  it('no modo TV deixa de fora o texto de apresentação', () => {
    render(<HomeHero summary={summary({})} refreshIntervalMs={300_000} tv />);
    expect(screen.queryByText(/Acompanhe em tempo real/)).toBeNull();
  });
});
