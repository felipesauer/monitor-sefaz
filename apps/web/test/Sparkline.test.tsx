import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MAX_POINTS, reduceValues, Sparkline } from '../src/components/Sparkline.js';

function paths(container: HTMLElement): SVGPathElement[] {
  return [...container.querySelectorAll('path')];
}

describe('Sparkline', () => {
  it('não desenha nada com menos de 2 pontos', () => {
    const { container } = render(<Sparkline values={[10]} color="#0f0" gradientId="g1" />);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('desenha área e linha', () => {
    const { container } = render(<Sparkline values={[1, 5, 2]} color="#0f0" gradientId="g2" />);
    expect(paths(container)).toHaveLength(2);
  });

  it('centraliza a série constante em vez de colar na borda', () => {
    // Latência estável é o caso comum; uma reta no topo ou no fundo pareceria bug.
    const { container } = render(<Sparkline values={[7, 7, 7]} color="#0f0" gradientId="g3" />);
    const line = paths(container)[1]!.getAttribute('d')!;
    expect(line).toBe('M0 16 L100 16');
  });

  it('mapeia o maior valor no topo e o menor na base', () => {
    const { container } = render(<Sparkline values={[0, 100]} color="#0f0" gradientId="g4" />);
    const line = paths(container)[1]!.getAttribute('d')!;
    expect(line).toBe('M0 32 L100 0');
  });

  it('fecha o caminho da área na base', () => {
    const { container } = render(<Sparkline values={[1, 2]} color="#0f0" gradientId="g5" />);
    expect(paths(container)[0]!.getAttribute('d')).toMatch(/L100 32 L0 32 Z$/);
  });

  it('usa o gradiente pelo id recebido', () => {
    const { container } = render(
      <Sparkline values={[1, 2]} color="#0f0" gradientId="spark-NFe:SP" />
    );
    expect(container.querySelector('linearGradient')?.id).toBe('spark-NFe:SP');
    expect(paths(container)[0]!.getAttribute('fill')).toBe('url(#spark-NFe:SP)');
  });

  it('é decorativo para leitores de tela', () => {
    const { container } = render(<Sparkline values={[1, 2]} color="#0f0" gradientId="g6" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('desenha no máximo MAX_POINTS pontos, com uma casa decimal', () => {
    const values = Array.from({ length: 180 }, (_, i) => (i * 37) % 101);
    const { container } = render(<Sparkline values={values} color="#0f0" gradientId="g7" />);
    const line = paths(container)[1]!.getAttribute('d')!;
    expect(line.split(' L').length).toBeLessThanOrEqual(MAX_POINTS);
    expect(line).not.toMatch(/\.\d\d/);
  });
});

describe('reduceValues', () => {
  it('não mexe em série curta', () => {
    expect(reduceValues([1, 2, 3], 5)).toEqual([1, 2, 3]);
  });

  it('agrupa e guarda o pico de cada grupo', () => {
    expect(reduceValues([1, 9, 2, 2, 3, 1, 8, 4], 4)).toEqual([9, 2, 3, 8]);
    expect(reduceValues([5, 1, 1, 1, 1, 1, 1], 3)).toEqual([5, 1, 1]);
  });
});
