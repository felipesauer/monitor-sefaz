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

  it('a tecla "/" abre a busca quando ela não está à vista, e Esc fecha', () => {
    // O jsdom não lê o CSS do Tailwind: esconde a busca da linha como o `hidden` faria.
    const style = document.createElement('style');
    style.textContent = '.hidden { display: none; }';
    document.head.append(style);
    renderHeader();
    fireEvent.keyDown(document.body, { key: '/' });
    const input = document.querySelector<HTMLInputElement>('#busca-celular input')!;
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.getElementById('busca-celular')).toBeNull();
    expect(screen.getByRole('button', { name: 'Buscar estado' })).toHaveFocus();
    style.remove();
  });

  it('a tecla "/" só põe o cursor na busca quando ela já está à vista', () => {
    renderHeader();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.getElementById('busca-celular')).toBeNull();
    expect(screen.getByRole('combobox')).toHaveFocus();
  });

  it('deixa as abas rolarem de lado sem a barra de rolagem', () => {
    renderHeader();
    const nav = screen.getByRole('navigation', { name: 'Seções do site' });
    expect(nav.querySelector('ul')).toHaveClass('no-scrollbar', 'overflow-x-auto');
  });
});

describe('Pular para o conteúdo', () => {
  it('é o primeiro link, leva o foco ao conteúdo e não troca o # do endereço', () => {
    window.history.replaceState(null, '', '/ocorrencia/#CTe-MT-20261215T1605Z');
    Element.prototype.scrollIntoView = vi.fn();
    render(
      <>
        <Header onToggleTheme={vi.fn()} />
        <main tabIndex={-1}>Conteúdo</main>
      </>
    );
    const skip = screen.getAllByRole('link')[0]!;
    expect(skip).toHaveTextContent('Pular para o conteúdo');
    fireEvent.click(skip);
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe('#CTe-MT-20261215T1605Z');
    window.history.replaceState(null, '', '/');
  });
});
