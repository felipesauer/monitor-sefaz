import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MaintenanceNotice } from '../src/components/MaintenanceNotice.js';

describe('MaintenanceNotice', () => {
  it('fora da janela, mostra a próxima manutenção e o atalho para a contingência', () => {
    // Quarta-feira, 16/12/2026, 12h em Brasília.
    render(<MaintenanceNotice now={Date.parse('2026-12-16T15:00:00Z')} />);
    expect(screen.getByText(/Manutenção programada do SVRS/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver contingência' })).toHaveAttribute(
      'href',
      '/contingencia/'
    );
  });

  it('dentro da janela, avisa e leva à contingência', () => {
    // Domingo, 20/12/2026, 8h em Brasília.
    render(<MaintenanceNotice now={Date.parse('2026-12-20T11:00:00Z')} />);
    expect(screen.getByRole('status')).toHaveTextContent('em manutenção programada agora');
    expect(screen.getByRole('link', { name: 'Ver contingência' })).toBeInTheDocument();
  });
});
