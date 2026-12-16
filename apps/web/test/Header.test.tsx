import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Header } from '../src/components/Header.js';

function renderHeader() {
  return render(
    <Header
      onToggleTheme={vi.fn()}
      refreshLabel="a cada 1 min"
      paused={false}
      onTogglePause={vi.fn()}
      onRefresh={vi.fn()}
    />
  );
}

describe('Header no celular', () => {
  it('abre a busca numa linha própria, já com o cursor, e fecha no mesmo botão', () => {
    renderHeader();
    const toggle = screen.getByRole('button', { name: 'Buscar estado' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById('busca-celular')).toBeNull();

    fireEvent.click(toggle);
    const row = document.getElementById('busca-celular');
    expect(row).not.toBeNull();
    const input = row!.querySelector('input');
    expect(input).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Fechar a busca' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fechar a busca' }));
    expect(document.getElementById('busca-celular')).toBeNull();
  });

  it('deixa as abas rolarem de lado sem a barra de rolagem', () => {
    renderHeader();
    const nav = screen.getByRole('navigation', { name: 'Seções do site' });
    expect(nav.querySelector('ul')).toHaveClass('no-scrollbar', 'overflow-x-auto');
  });
});
