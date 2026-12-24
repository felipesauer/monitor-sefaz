import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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

  it('marca o número estimado pela conexão', () => {
    render(
      <BrazilLatencyCard
        uf="SP"
        services={[service('NFe:SP', 300)]}
        file={{ ...file, estimated: ['NFe:SP'] }}
        now={at + 1}
      />
    );
    expect(screen.getByText('(estimado)')).toBeInTheDocument();
  });

  it('marca o número medido pela Globalping', () => {
    render(
      <BrazilLatencyCard
        uf="SP"
        services={[service('NFe:SP', 300)]}
        file={{ ...file, globalping: ['NFe:SP'] }}
        now={at + 1}
      />
    );
    expect(screen.getByText('(Globalping)')).toBeInTheDocument();
  });

  it('marca com um rótulo só o estimado pela conexão que a Globalping mediu', () => {
    render(
      <BrazilLatencyCard
        uf="AM"
        services={[service('NFe:SP', 300)]}
        file={{ ...file, estimated: ['NFe:SP'], globalping: ['NFe:SP'] }}
        now={at + 1}
      />
    );
    const label = screen.getByText('(estimado, Globalping)');
    expect(label.getAttribute('title')).toContain('pede certificado digital');
    expect(screen.queryByText('(estimado)')).toBeNull();
    expect(screen.queryByText('(Globalping)')).toBeNull();
  });

  it('desenha as 24 h do documento escolhido', () => {
    const withHistory = {
      ...file,
      services: { 'NFe:SP': 53, 'CTe:SP': 40 },
      history: {
        start: '2026-12-15T17:00:00Z',
        stepMinutes: 15,
        series: [
          [50, 52, 55, 53],
          [40, null, 41, 39],
        ],
        index: { 'NFe:SP': 0, 'CTe:SP': 1 },
      },
    };
    render(
      <BrazilLatencyCard
        uf="SP"
        services={[service('NFe:SP', 300), service('CTe:SP', 200)]}
        file={withHistory}
        now={at + 1}
      />
    );
    expect(screen.getByText('Últimas 24 horas, de São Paulo')).toBeInTheDocument();
    const nfe = screen.getByRole('button', { name: 'NF-e' });
    const cte = screen.getByRole('button', { name: 'CT-e' });
    expect(nfe).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(cte);
    expect(cte).toHaveAttribute('aria-pressed', 'true');
    expect(nfe).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('sem série no arquivo, não mostra o gráfico', () => {
    render(
      <BrazilLatencyCard uf="SP" services={[service('NFe:SP', 300)]} file={file} now={at + 1} />
    );
    expect(screen.queryByText('Últimas 24 horas, de São Paulo')).toBeNull();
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
