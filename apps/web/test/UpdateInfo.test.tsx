import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { UpdateInfo } from '../src/components/UpdateInfo.js';
import { stateTextColor } from '../src/components/serviceState.js';
import { STALE_AFTER_MS } from '../src/lib/time.js';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

describe('UpdateInfo', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coleta recente: mostra há quanto tempo atualizou e a próxima', () => {
    vi.useFakeTimers({ now: NOW });
    const generatedAt = new Date(NOW - 2 * 60_000).toISOString();
    render(<UpdateInfo generatedAt={generatedAt} />);

    expect(screen.getByText(/Atualizado há 2 min · próxima em ~3 min/)).toBeInTheDocument();
    expect(screen.queryByText(/Sem coleta nova/)).not.toBeInTheDocument();
  });

  it('sem coleta nova há 30 min ou mais: avisa que os status podem estar velhos', () => {
    vi.useFakeTimers({ now: NOW });
    const generatedAt = new Date(NOW - STALE_AFTER_MS - 10 * 60_000).toISOString();
    render(<UpdateInfo generatedAt={generatedAt} />);

    const warning = screen.getByRole('status');
    expect(warning).toHaveTextContent(
      'Sem coleta nova há 40 min: os status podem estar desatualizados.'
    );
    expect(warning.getAttribute('style')).toContain(stateTextColor('var(--slow)'));
    expect(warning.querySelector('span')?.getAttribute('style')).toContain('var(--slow)');
    expect(screen.queryByText(/próxima em/)).not.toBeInTheDocument();
  });

  it.each([
    [10_000, 'Atualizado há 10 s · próxima em ~5 min'],
    [4.5 * 60_000, 'Atualizado há 5 min · próxima em menos de 1 min'],
    [7 * 60_000, 'Atualizado há 7 min · próxima a qualquer momento'],
    [26 * 3_600_000, 'Sem coleta nova há 1 dia'],
    [42 * 86_400_000, 'Sem coleta nova há 42 dias'],
  ])('com a leitura de %d ms atrás: %s', (age, text) => {
    vi.useFakeTimers({ now: NOW });
    render(<UpdateInfo generatedAt={new Date(NOW - age).toISOString()} />);
    expect(document.body).toHaveTextContent(text);
  });
});
