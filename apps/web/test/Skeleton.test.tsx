import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Skeleton, SkeletonLines } from '../src/components/Skeleton.js';

describe('Skeleton', () => {
  it('mostra um bloco escondido do leitor de tela e avisa "Carregando…"', () => {
    const { container } = render(<Skeleton className="h-3 w-10" />);
    const block = container.querySelector('.skeleton');
    expect(block).toHaveAttribute('aria-hidden');
    expect(block).toHaveClass('h-3', 'w-10');
    expect(screen.getByText('Carregando…')).toHaveClass('sr-only');
  });

  it('sem rótulo, não repete o aviso quando outro elemento já avisa', () => {
    const { container } = render(<Skeleton label="" />);
    expect(container).toHaveTextContent('');
    expect(container.querySelector('.sr-only')).toBeNull();
  });

  it('em linhas, desenha a quantidade pedida com o aviso para leitor de tela', () => {
    const { container } = render(<SkeletonLines lines={4} label="Carregando as publicações…" />);
    expect(container.querySelectorAll('.skeleton')).toHaveLength(4);
    expect(screen.getByText('Carregando as publicações…')).toHaveClass('sr-only');
  });
});
