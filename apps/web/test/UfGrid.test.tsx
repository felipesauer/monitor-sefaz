import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { ALL_UFS, DocumentType } from '@monitor-sefaz/catalog';
import { UfGrid } from '../src/components/UfGrid.js';

const svc = (
  uf: string,
  document: ServiceStatusDTO['document'],
  over: Partial<ServiceStatusDTO> = {}
): ServiceStatusDTO => ({
  id: `${document}:${uf}`,
  document,
  uf,
  authorizer: uf,
  environment: 'production',
  state: 'OPERATIONAL',
  cStat: 107,
  xMotivo: null,
  latencyMs: 200,
  error: null,
  checkedAt: '2026-12-15T12:00:00.000Z',
  ...over,
});

const DOCS = [DocumentType.NFe, DocumentType.NFCe];

describe('UfGrid', () => {
  it('um cartão por estado, com o pior primeiro e link para a página dele', () => {
    render(
      <UfGrid
        services={[
          svc('SP', DocumentType.NFe),
          svc('SP', DocumentType.NFCe, { latencyMs: 400 }),
          svc('AM', DocumentType.NFe, { state: 'DOWN', cStat: 109, latencyMs: 0 }),
        ]}
        documents={DOCS}
        ufs={['SP', 'AM']}
      />
    );
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveTextContent(/Amazonas.*Indisponível/);
    expect(links[1]).toHaveTextContent(/São Paulo.*Operacional/);
    expect(links[1]).toHaveAttribute('href', '/sefaz-sp/');
    expect(within(links[1]!).getByText('300 ms')).toBeInTheDocument();
    // O documento sem leitura continua com o chip, apagado.
    expect(within(links[0]!).getByTitle('NFC-e: sem leitura')).toBeInTheDocument();
  });

  it('diz qual documento está com problema, em texto e com um sinal além da cor', () => {
    render(
      <UfGrid
        services={[
          svc('MT', DocumentType.NFe),
          svc('MT', DocumentType.CTe, { state: 'DOWN', cStat: 109 }),
        ]}
        documents={[DocumentType.NFe, DocumentType.CTe]}
        ufs={['MT']}
      />
    );
    const card = screen.getByRole('link', { name: /Mato Grosso.*CT-e: indisponível/ });
    // O documento no ar vai só pelo nome, sem repetir "operacional".
    expect(card).not.toHaveAccessibleName(/operacional/i);
    const down = within(card).getByTitle('CT-e: Indisponível');
    const up = within(card).getByTitle('NF-e: Operacional');
    expect(down.querySelector('svg')).not.toBeNull();
    expect(down).toHaveClass('font-bold');
    expect(up.querySelector('svg')).toBeNull();
    expect(up).not.toHaveClass('font-bold');
  });

  it('um documento sem dados tem o sinal dele, mas não o destaque de problema', () => {
    render(
      <UfGrid
        services={[svc('MT', DocumentType.NFe, { state: 'ERROR' })]}
        documents={DOCS}
        ufs={['MT']}
      />
    );
    expect(screen.getByRole('link', { name: /NF-e: sem dados/ })).toBeInTheDocument();
    const chip = screen.getByTitle('NF-e: Sem dados');
    expect(chip.querySelector('svg')).not.toBeNull();
    expect(chip).not.toHaveClass('font-bold');
  });

  it('com "Só com problema" mostra só os estados fora do normal', () => {
    render(
      <UfGrid
        services={[
          svc('SP', DocumentType.NFe),
          svc('BA', DocumentType.NFe, { state: 'CONTINGENCY' }),
        ]}
        documents={DOCS}
        ufs={['SP', 'BA']}
        onlyProblems
      />
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent(/Bahia.*Contingência/);
  });

  it('avisa quando nenhum estado tem problema', () => {
    render(
      <UfGrid
        services={[svc('SP', DocumentType.NFe)]}
        documents={DOCS}
        ufs={ALL_UFS}
        onlyProblems
      />
    );
    expect(screen.getByText('Nenhum estado com problema agora.')).toBeInTheDocument();
  });

  it('enquanto carrega, mostra um cartão por estado com "Carregando…"', () => {
    render(<UfGrid services={[]} documents={DOCS} ufs={['SP', 'MT']} loading />);
    expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByText('Carregando…')).toHaveLength(2);
  });
});
