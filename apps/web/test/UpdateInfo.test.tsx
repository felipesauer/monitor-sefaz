import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { STALE_AFTER_MS, UpdateInfo } from '../src/components/UpdateInfo.js';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');
const FIVE_MIN = 5 * 60_000;

describe('UpdateInfo', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coleta recente: mostra há quanto tempo atualizou e a próxima', () => {
    vi.useFakeTimers({ now: NOW });
    const generatedAt = new Date(NOW - 2 * 60_000).toISOString();
    render(<UpdateInfo generatedAt={generatedAt} refreshIntervalMs={FIVE_MIN} />);

    expect(screen.getByText(/Atualizado há 2 min · próxima em ~3 min/)).toBeInTheDocument();
    expect(screen.queryByText(/Sem coleta nova/)).not.toBeInTheDocument();
  });

  it('sem coleta nova há 30 min ou mais: avisa que os status podem estar velhos', () => {
    vi.useFakeTimers({ now: NOW });
    const generatedAt = new Date(NOW - STALE_AFTER_MS - 10 * 60_000).toISOString();
    render(<UpdateInfo generatedAt={generatedAt} refreshIntervalMs={FIVE_MIN} />);

    const warning = screen.getByRole('status');
    expect(warning).toHaveTextContent(
      'Sem coleta nova há 40 min: os status podem estar desatualizados.'
    );
    expect(screen.queryByText(/próxima em/)).not.toBeInTheDocument();
  });
});
