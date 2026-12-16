import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ServiceStatusDTO, UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { UfDocCards, lastDays, overallUptime } from '../src/components/UfDocCards.js';

const daily: UptimeDailyDTO = {
  v: 1,
  updatedAt: '2026-12-15T15:00:00.000Z',
  days: {
    '2026-12-15': { 'NFe:MT': [100, 100] },
    '2026-12-14': { 'NFe:MT': [90, 100] },
    '2026-12-13': { 'NFe:MT': [995, 1000] },
  },
};

const service = (document: string, state: ServiceStatusDTO['state'] = 'OPERATIONAL') =>
  ({
    id: `${document}:MT`,
    document,
    uf: 'MT',
    authorizer: 'MT',
    state,
    latencyMs: 64,
    checkedAt: '2026-12-15T15:00:00.000Z',
  }) as ServiceStatusDTO;

describe('lastDays', () => {
  it('devolve os dias do mais antigo para hoje, com a fração no ar', () => {
    const days = lastDays(daily, 'NFe:MT', 30);
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toEqual({ day: '2026-12-15', ratio: 1 });
    expect(days.at(-2)).toEqual({ day: '2026-12-14', ratio: 0.9 });
    expect(days[0]).toEqual({ day: '2026-11-16', ratio: null });
  });

  it('soma as leituras dos dias com dado', () => {
    const days = lastDays(daily, 'NFe:MT', 30);
    expect(overallUptime(days, daily, 'NFe:MT')).toBeCloseTo(1185 / 1200);
    expect(overallUptime(days, daily, 'CTe:MT')).toBeNull();
  });
});

describe('UfDocCards', () => {
  it('mostra um cartão por documento e abre o detalhe no clique', () => {
    const onSelect = vi.fn();
    render(
      <UfDocCards
        documents={['NFe', 'NFCe', 'CTe']}
        services={[service('NFe'), service('CTe', 'DOWN')]}
        daily={daily}
        onSelect={onSelect}
      />
    );
    // Só os documentos com leitura viram cartão; os outros vão numa linha só.
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Sem leitura neste estado:')).toBeInTheDocument();
    expect(screen.getByText('NFC-e')).toBeInTheDocument();
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /Últimos 30 dias: 2 dias com queda/ })).toHaveLength(
      1
    );
    fireEvent.click(screen.getByRole('button', { name: /^NF-e/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'NFe:MT' }));
  });

  it('marca cada cartão como ocupado enquanto carrega', () => {
    const { container } = render(
      <UfDocCards loading documents={['NFe', 'CTe']} services={[]} onSelect={() => {}} />
    );
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(2);
    expect(screen.getAllByText('Carregando…')).toHaveLength(2);
  });
});
