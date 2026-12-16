import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Footer } from '../src/components/Footer.js';

describe('Footer', () => {
  it('desenha a marca do GitHub no link do repositório', () => {
    render(<Footer />);

    const link = screen.getByRole('link', { name: 'Código no GitHub' });
    expect(link).toHaveAttribute('href', 'https://github.com/felipesauer/monitor-sefaz');
    const mark = link.querySelector('svg');
    expect(mark).not.toBeNull();
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark?.querySelector('path')?.getAttribute('d')).toBeTruthy();
  });
});

describe('Footer: fontes', () => {
  it('lista a página oficial de cada documento, e não só a da NF-e', () => {
    render(<Footer />);

    const fontes = screen.getByRole('region', { name: 'Fontes oficiais' });
    const hrefs = Array.from(fontes.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    for (const doc of ['Nfe', 'Nfce', 'Cte', 'Mdfe', 'Bpe', 'Nfcom', 'Nf3e']) {
      expect(hrefs).toContain(`https://dfe-portal.svrs.rs.gov.br/${doc}/Disponibilidade`);
    }
    expect(hrefs).toContain('https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx');
    expect(hrefs).toContain('https://www.cte.fazenda.gov.br/portal/disponibilidade.aspx');
    expect(fontes).toHaveTextContent('MDF-e e DC-e');
    expect(fontes).toHaveTextContent('IntegraNotas, que não é oficial');
  });

  it('aponta a API, o MCP, o RSS e o "Como medimos"', () => {
    render(<Footer />);

    const dev = screen.getByRole('region', { name: 'Para desenvolvedores' });
    expect(dev).toHaveTextContent('API pública (OpenAPI)');
    expect(screen.getByRole('link', { name: 'Servidor MCP para IA' })).toHaveAttribute(
      'href',
      expect.stringContaining('packages/mcp')
    );
    expect(screen.getByRole('link', { name: 'RSS das ocorrências' })).toHaveAttribute(
      'href',
      expect.stringMatching(/feed\.xml$/)
    );
    expect(screen.getByRole('link', { name: 'Como medimos' })).toHaveAttribute(
      'href',
      expect.stringMatching(/disponibilidade\/#como-medimos$/)
    );
  });
});
