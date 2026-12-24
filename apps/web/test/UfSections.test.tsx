import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { UfSections } from '../src/components/UfSections.js';

const DOCS = [DocumentType.NFe, DocumentType.BPe];

function service(
  document: ServiceStatusDTO['document'],
  uf: string,
  state: ServiceStatusDTO['state'] = 'OPERATIONAL',
  authorizer = 'SVRS'
): ServiceStatusDTO {
  return {
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer,
    environment: 'production',
    state,
    cStat: 107,
    xMotivo: null,
    latencyMs: 240,
    error: null,
    checkedAt: '2026-11-11T00:00:00.000Z',
  };
}

const sectionTitles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('UfSections', () => {
  it('põe o estado com problema primeiro e os demais em ordem alfabética', () => {
    render(
      <UfSections
        services={[
          service(DocumentType.NFe, 'AC'),
          service(DocumentType.BPe, 'AC'),
          service(DocumentType.NFe, 'SP', 'DOWN', 'SP'),
          service(DocumentType.NFe, 'BA', 'OPERATIONAL', 'BA'),
          service(DocumentType.BPe, 'BA'),
        ]}
        documents={DOCS}
        ufs={['AC', 'BA', 'SP']}
        series={{}}
        onSelect={() => {}}
      />
    );
    expect(sectionTitles()).toEqual(['São Paulo', 'Acre', 'Bahia']);
    const sp = screen.getByRole('region', { name: 'São Paulo' });
    expect(within(sp).getByText('1 com problema')).toBeInTheDocument();
    expect(within(sp).getByAltText('Bandeira de São Paulo')).toHaveAttribute(
      'src',
      '/flags/sp.png'
    );
  });

  it('marca o documento que a leitura não trouxe no estado', () => {
    render(
      <UfSections
        services={[service(DocumentType.NFe, 'SP', 'OPERATIONAL', 'SP')]}
        documents={DOCS}
        ufs={['SP']}
        series={{}}
        onSelect={() => {}}
      />
    );
    expect(screen.getByText('Sem leitura')).toBeInTheDocument();
    expect(screen.getByText('Tudo no ar')).toBeInTheDocument();
  });

  it('diz que o servidor do documento sem leitura responde, pela medida de São Paulo', () => {
    render(
      <UfSections
        services={[service(DocumentType.NFe, 'SP', 'OPERATIONAL', 'SP')]}
        documents={DOCS}
        ufs={['SP']}
        series={{}}
        onSelect={() => {}}
        brazil={{
          v: 1,
          measuredAt: new Date().toISOString(),
          colo: 'GRU',
          services: { 'BPe:SP': 26 },
        }}
      />
    );
    expect(screen.queryByText('Sem leitura')).not.toBeInTheDocument();
    expect(screen.getByText('Servidor responde')).toBeInTheDocument();
    expect(screen.getByText('26')).toBeInTheDocument();
  });

  it('mantém "Sem leitura" quando o servidor não respondeu ou a medida é velha', () => {
    render(
      <UfSections
        services={[service(DocumentType.NFe, 'SP', 'OPERATIONAL', 'SP')]}
        documents={DOCS}
        ufs={['SP']}
        series={{}}
        onSelect={() => {}}
        brazil={{
          v: 1,
          measuredAt: '2020-01-01T00:00:00Z',
          colo: 'GRU',
          services: { 'BPe:SP': 26 },
        }}
      />
    );
    expect(screen.getByText('Sem leitura')).toBeInTheDocument();
  });

  it('abre o serviço ao clicar no card', () => {
    const onSelect = vi.fn();
    render(
      <UfSections
        services={[service(DocumentType.NFe, 'AC'), service(DocumentType.BPe, 'AC')]}
        documents={DOCS}
        ufs={['AC']}
        series={{}}
        onSelect={onSelect}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /NF-e/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'NFe:AC' }));
  });

  it('mostra um card de espera por documento enquanto carrega', () => {
    const { container } = render(
      <UfSections
        loading
        services={[]}
        documents={DOCS}
        ufs={['AC', 'SP']}
        series={{}}
        onSelect={() => {}}
      />
    );
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(4);
    expect(sectionTitles()).toEqual(['Acre', 'São Paulo']);
  });

  it('no modo compacto mostra um botão por documento, com a disponibilidade de 24h no cabeçalho', () => {
    const onSelect = vi.fn();
    const pt = (iso: string, state: ServiceStatusDTO['state']) => ({
      timestamp: iso,
      state,
      cStat: null,
      latencyMs: 100,
    });
    render(
      <UfSections
        compact
        services={[service(DocumentType.NFe, 'AC'), service(DocumentType.BPe, 'AC')]}
        documents={DOCS}
        ufs={['AC']}
        series={{
          'NFe:AC': [pt('2026-11-11T10:00:00Z', 'OPERATIONAL'), pt('2026-11-11T10:05:00Z', 'DOWN')],
          'BPe:AC': [
            pt('2026-11-11T10:00:00Z', 'OPERATIONAL'),
            pt('2026-11-11T10:05:00Z', 'OPERATIONAL'),
          ],
        }}
        onSelect={onSelect}
      />
    );
    expect(screen.getByText('75% · 24h')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /BP-e/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'BPe:AC' }));
    expect(screen.queryByText('tempo de acesso')).toBeNull();
  });

  it('adia o desenho só dos estados depois dos primeiros, e só quando pedido', () => {
    const ufs = ['AC', 'AL', 'AM', 'AP', 'BA'] as const;
    const services = ufs.flatMap((uf) => [
      service(DocumentType.NFe, uf),
      service(DocumentType.BPe, uf),
    ]);
    const { container, rerender } = render(
      <UfSections services={services} documents={DOCS} ufs={ufs} series={{}} onSelect={() => {}} />
    );
    expect(container.querySelectorAll('section[class*="content-visibility"]')).toHaveLength(0);
    rerender(
      <UfSections
        deferOffscreen
        services={services}
        documents={DOCS}
        ufs={ufs}
        series={{}}
        onSelect={() => {}}
      />
    );
    // Em ordem de nome: Acre, Alagoas, Amapá ficam; Amazonas e Bahia adiam.
    const deferred = [...container.querySelectorAll('section[class*="content-visibility"]')];
    expect(deferred.map((s) => s.id)).toEqual(['uf-AM', 'uf-BA']);
    // Reserva a altura pelas linhas de cards: 2 documentos = 1 linha em cada largura.
    const am = deferred[0] as HTMLElement;
    expect(am.classList.contains('uf-deferred')).toBe(true);
    expect(am.style.getPropertyValue('--rows')).toBe('1');
    expect(am.style.getPropertyValue('--rows-lg')).toBe('1');
  });

  it('monta os cards dos estados adiados só quando a seção chega perto da tela', () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) {
          callbacks.push(cb);
        }
        public observe() {}
        public disconnect() {}
      }
    );
    const ufs = ['AC', 'AL', 'AM', 'AP', 'BA'] as const;
    const services = ufs.flatMap((uf) => [
      service(DocumentType.NFe, uf),
      service(DocumentType.BPe, uf),
    ]);
    render(
      <UfSections
        deferOffscreen
        services={services}
        documents={DOCS}
        ufs={ufs}
        series={{}}
        onSelect={() => {}}
      />
    );
    const cards = (name: string) =>
      within(screen.getByRole('region', { name })).queryAllByRole('button');
    expect(cards('Acre')).toHaveLength(2);
    expect(cards('Bahia')).toHaveLength(0);
    act(() => {
      for (const cb of callbacks)
        cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(cards('Bahia')).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});
