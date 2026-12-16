import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageHero } from '../src/components/PageHero.js';
import { Kpi, KpiStrip, KpiUnit } from '../src/components/Kpi.js';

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

  it('pinta a faixa escura e põe os números numa faixa sem caixas, com contexto', () => {
    render(
      <PageHero eyebrow="Ocorrências" title="Ocorrências da SEFAZ" intro="Texto">
        <KpiStrip>
          <Kpi label="Ocorrências no período" context="3 a menos que nos 30 dias anteriores">
            41
          </Kpi>
        </KpiStrip>
      </PageHero>
    );
    const faixa = screen.getByRole('region', { name: 'Ocorrências da SEFAZ' });
    expect(faixa.style.background).toBe('var(--hero-bg)');
    expect(faixa.style.getPropertyValue('--border')).toBe('var(--hero-surface)');
    const numero = screen.getByText('Ocorrências no período').parentElement!;
    expect(numero.parentElement).toHaveClass('kpi-strip');
    expect(numero.style.background).toBe('');
    expect(numero).toHaveTextContent('3 a menos que nos 30 dias anteriores');
  });
});
