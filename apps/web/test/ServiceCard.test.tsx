import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { ServiceCard, ServiceCardPlaceholder } from '../src/components/ServiceCard.js';

function service(overrides: Partial<ServiceStatusDTO> = {}): ServiceStatusDTO {
  return {
    id: 'NFe:SP',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: null,
    latencyMs: 240,
    error: null,
    checkedAt: '2026-06-03T12:00:00.000Z',
    ...overrides,
  };
}

describe('ServiceCard', () => {
  it('mostra UF, autorizador, estado e latência', () => {
    render(
      <ServiceCard
        service={service({ id: 'NFe:AC', uf: 'AC', authorizer: 'SVRS' })}
        onSelect={() => {}}
      />
    );
    expect(screen.getByText('AC')).toBeInTheDocument();
    expect(screen.getByText('SVRS')).toBeInTheDocument();
    expect(screen.getByText('Operacional')).toBeInTheDocument();
    expect(screen.getByText('240')).toBeInTheDocument();
    expect(screen.getByText('ms')).toBeInTheDocument();
  });

  it('formata latência ≥ 1s em segundos', () => {
    render(<ServiceCard service={service({ latencyMs: 1500 })} onSelect={() => {}} />);
    expect(screen.getByText('1,5')).toBeInTheDocument();
    expect(screen.getByText('s')).toBeInTheDocument();
  });

  it('dispara onSelect ao clicar', () => {
    const onSelect = vi.fn();
    render(<ServiceCard service={service()} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('mostra o frescor "verificado pela SEFAZ" quando há sourceCheckedAt (HH:MM)', () => {
    render(<ServiceCard service={service({ sourceCheckedAt: '17:33:53' })} onSelect={() => {}} />);
    expect(screen.getByText(/verificado pela SEFAZ às 17:33/)).toBeInTheDocument();
  });

  it('omite o frescor quando a fonte não publica sourceCheckedAt', () => {
    render(<ServiceCard service={service()} onSelect={() => {}} />);
    expect(screen.queryByText(/verificado pela SEFAZ/)).not.toBeInTheDocument();
  });

  it('reserva a linha do frescor mesmo sem sourceCheckedAt, para os cards terem a mesma altura', () => {
    const { container } = render(<ServiceCard service={service()} onSelect={() => {}} />);
    expect(container.querySelector('p[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('ServiceCardPlaceholder', () => {
  it('mostra o card de espera com o documento e o autorizador do catálogo', () => {
    const { container } = render(
      <ServiceCardPlaceholder kind="loading" document="NFe" uf="SP" authorizer="SP" />
    );
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
    expect(screen.getByText('São Paulo · NF-e')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
  });

  it('marca o documento que a leitura não trouxe, sem botão para abrir', () => {
    render(<ServiceCardPlaceholder kind="no-source" document="BPe" uf="SP" authorizer="SP" />);
    expect(screen.getByText('Sem leitura pública')).toBeInTheDocument();
    expect(screen.getByText('Sem fonte pública neste estado')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
