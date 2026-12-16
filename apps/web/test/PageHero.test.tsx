import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageHero } from '../src/components/PageHero.js';
import { Kpi, KpiUnit } from '../src/components/Kpi.js';

describe('PageHero', () => {
  it('mostra o nome da aba, o título, o texto e os números', () => {
    render(
      <PageHero eyebrow="Ocorrências" title="Ocorrências da SEFAZ" intro="Texto da aba">
        <dl>
          <Kpi label="Em andamento agora">
            2<KpiUnit> serviços</KpiUnit>
          </Kpi>
        </dl>
      </PageHero>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Ocorrências da SEFAZ' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Ocorrências da SEFAZ' })).toHaveTextContent(
      'Ocorrências'
    );
    expect(screen.getByText('Texto da aba')).toBeInTheDocument();
    expect(screen.getByText('Em andamento agora').nextElementSibling).toHaveTextContent(
      '2 serviços'
    );
  });

  it('fica sem a lista de números quando a aba não tem', () => {
    const { container } = render(
      <PageHero eyebrow="Notícias" title="Notícias da SEFAZ e dos DF-e" intro="Texto" />
    );
    expect(container.querySelector('dl')).toBeNull();
  });
});
