import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UptimeMap, uptimeScaleColor } from '../src/components/UptimeMap.js';
import type { RankingRow } from '../src/lib/ranking.js';

vi.mock('../src/hooks/useHydrated.js', () => ({ useHydrated: () => true }));

const row = (uf: string, percent: number): RankingRow =>
  ({ uf, overall: { percent, days: 8 }, documents: {}, perDay: [] }) as unknown as RankingRow;

describe('uptimeScaleColor', () => {
  it('vai do vermelho no piso ao verde em 100%, passando pelo amarelo', () => {
    expect(uptimeScaleColor(96, 96)).toBe('color-mix(in oklab, var(--slow) 0%, var(--down))');
    expect(uptimeScaleColor(95, 96)).toBe('color-mix(in oklab, var(--slow) 0%, var(--down))');
    expect(uptimeScaleColor(98, 96)).toBe('color-mix(in oklab, var(--ok) 0%, var(--slow))');
    expect(uptimeScaleColor(100, 96)).toBe('color-mix(in oklab, var(--ok) 100%, var(--slow))');
  });
});

describe('UptimeMap', () => {
  it('liga cada estado à página dele, com o número no rótulo', () => {
    render(<UptimeMap rows={[row('BA', 97.26), row('MS', 99.36)]} floor={96} />);
    const ba = screen.getByRole('link', { name: 'Bahia: 97,26% no ar' });
    expect(ba.getAttribute('href')).toBe('/sefaz-ba/');
    expect(screen.getByRole('link', { name: 'São Paulo: sem leitura no mês' })).toBeTruthy();
    fireEvent.mouseEnter(ba);
    expect(screen.getByText('Bahia: 97,26% no ar')).toBeTruthy();
    expect(screen.getByText('96%')).toBeTruthy();
  });
});
