import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { BrazilLatencyCard } from '../src/components/BrazilLatencyCard.js';
import { BRAZIL_LATENCY_MAX_AGE_MS } from '../src/lib/brazilLatency.js';

const service = (id: string, latencyMs: number) =>
  ({ id, document: id.split(':')[0], uf: 'SP', latencyMs }) as unknown as ServiceStatusDTO;

const file = {
  v: 1 as const,
  measuredAt: '2026-12-15T18:00:00Z',
  colo: 'GRU',
  services: { 'NFe:SP': 53 },
};
const at = Date.parse(file.measuredAt);

describe('BrazilLatencyCard', () => {
  it('mostra a tabela com a medida recente', () => {
    render(
      <BrazilLatencyCard uf="SP" services={[service('NFe:SP', 300)]} file={file} now={at + 1} />
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('com a medida velha, diz desde quando parou em vez de mostrar números antigos', () => {
    render(
      <BrazilLatencyCard
        uf="SP"
        services={[service('NFe:SP', 300)]}
        file={file}
        now={at + BRAZIL_LATENCY_MAX_AGE_MS + 1}
      />
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/parou de chegar/)).toBeInTheDocument();
  });

  it('some quando a UF não entra na sonda', () => {
    const { container } = render(
      <BrazilLatencyCard uf="RJ" services={[service('NFe:RJ', 300)]} file={file} now={at + 1} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
