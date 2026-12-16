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

  it('abre com o caminho de volta ao painel, como no protótipo', () => {
    render(<PageHero eyebrow="Ocorrências" title="Ocorrências da SEFAZ" intro="Texto" />);
    const caminho = screen.getByRole('navigation', { name: 'Caminho' });
    expect(caminho).toHaveTextContent('Painel / Ocorrências');
    expect(screen.getByRole('link', { name: 'Painel' })).toHaveAttribute(
      'href',
      import.meta.env.BASE_URL
    );
    expect(screen.getByText('Ocorrências', { selector: '[aria-current="page"]' })).toBeVisible();
  });

  it('pinta a faixa escura e dá às caixas de número o fundo da faixa', () => {
    render(
      <PageHero eyebrow="Ocorrências" title="Ocorrências da SEFAZ" intro="Texto">
        <dl>
          <Kpi label="Ocorrências no período">41</Kpi>
        </dl>
      </PageHero>
    );
    const faixa = screen.getByRole('region', { name: 'Ocorrências da SEFAZ' });
    expect(faixa.style.background).toBe('var(--hero-bg)');
    expect(faixa.style.getPropertyValue('--kpi-bg')).toBe('var(--hero-surface)');
    const caixa = screen.getByText('Ocorrências no período').parentElement;
    expect(caixa?.style.background).toBe('var(--kpi-bg, transparent)');
  });
});
