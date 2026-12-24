import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { UfHero } from '../src/components/UfHero.js';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

const svc = (
  document: ServiceStatusDTO['document'],
  over: Partial<ServiceStatusDTO> = {}
): ServiceStatusDTO => ({
  id: `${document}:MT`,
  document,
  uf: 'MT',
  authorizer: 'MT',
  environment: 'production',
  state: 'OPERATIONAL',
  cStat: 107,
  xMotivo: null,
  latencyMs: 400,
  error: null,
  checkedAt: '2026-12-15T12:00:00.000Z',
  ...over,
});

const base = {
  uf: 'MT' as const,
  breadcrumb: <nav aria-label="Trilha de navegação">Monitor SEFAZ / SEFAZ-MT</nav>,
  intro: 'Texto de apresentação',
  now: NOW,
  nfeContingency: 'SVCAN',
  incidentPeriod: 'em 90 dias',
};

const kpi = (label: string) => screen.getByText(label).nextElementSibling;

describe('UfHero', () => {
  it('mostra a bandeira, o título e os quatro números com tudo no ar', () => {
    render(
      <UfHero
        {...base}
        loading={false}
        services={[svc(DocumentType.NFe), svc(DocumentType.NFCe, { latencyMs: 600 })]}
        lastIncidentAt={NOW - 3 * 86_400_000}
      />
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Status da SEFAZ-MT agora');
    expect(screen.getByRole('img', { name: 'Bandeira de Mato Grosso' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Todos os 2 serviços de Mato Grosso estão no ar'
    );
    expect(kpi('Serviços no ar')).toHaveTextContent('2 / 2');
    expect(kpi('Tempo médio de acesso')).toHaveTextContent('500 ms');
    expect(kpi('Última queda')).toHaveTextContent('há 3 dias');
    expect(kpi('Contingência da NF-e')).toHaveTextContent('SVC-AN');
  });

  it('se ninguém viu a última queda acabar, não diz quanto ela durou', () => {
    const end = NOW - 2 * 86_400_000;
    render(
      <UfHero
        {...base}
        loading={false}
        services={[svc(DocumentType.NFe)]}
        lastIncidentAt={end}
        lastIncident={{
          document: 'NFe',
          authorizer: 'MT',
          ufs: ['MT'],
          state: 'DOWN',
          start: end - 1_200_000,
          end,
          lastReadAt: end,
        }}
      />
    );
    expect(screen.getByText(/sem leitura desde 13\/12\/2026 às 09:00/)).toBeInTheDocument();
    expect(screen.queryByText(/durou/)).toBeNull();
  });

  it('lista os serviços com problema', () => {
    render(
      <UfHero
        {...base}
        loading={false}
        services={[
          svc(DocumentType.NFe, { state: 'DOWN', cStat: 109, latencyMs: 0 }),
          svc(DocumentType.CTe),
        ]}
        lastIncidentAt={NOW}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Há serviços com problema em Mato Grosso agora: 1 de 2 no ar'
    );
    expect(screen.getByText(/Com problema:/)).toHaveTextContent('NF-e');
    expect(kpi('Última queda')).toHaveTextContent('agora');
  });

  it('cita todo documento em contingência e o SVC dele', () => {
    render(
      <UfHero
        {...base}
        loading={false}
        services={[
          svc(DocumentType.NFe),
          svc(DocumentType.CTe, { state: 'CONTINGENCY' }),
          svc(DocumentType.MDFe, { state: 'CONTINGENCY' }),
        ]}
        lastIncidentAt={null}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Todos os 3 serviços de Mato Grosso estão no ar, 2 em contingência'
    );
    const line = screen.getByText(/^Em contingência:/);
    expect(line).toHaveTextContent('CT-e pelo SVC-RS, MDF-e. Para emitir');
    expect(line.querySelector('a')).toHaveAttribute('href', '/contingencia/');
    expect(document.body).not.toHaveTextContent('Com problema:');
  });

  it('com a fonte fora, diz que falta leitura e não que há problema na SEFAZ', () => {
    const { rerender } = render(
      <UfHero
        {...base}
        loading={false}
        services={[svc(DocumentType.NFe), svc(DocumentType.CTe, { state: 'ERROR' })]}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nenhum problema nos serviços lidos de Mato Grosso: 1 no ar e 1 sem leitura'
    );
    expect(document.body).not.toHaveTextContent('Com problema:');
    expect(screen.getByText(/^Sem leitura: CT-e\./)).toBeInTheDocument();

    rerender(
      <UfHero {...base} loading={false} services={[svc(DocumentType.CTe, { state: 'ERROR' })]} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('com leitura agora');
    expect(kpi('Serviços no ar')).toHaveTextContent('n/d');
  });

  it('com a leitura velha, diz de quando ela é em vez de "estão no ar"', () => {
    render(
      <UfHero
        {...base}
        loading={false}
        services={[svc(DocumentType.NFe), svc(DocumentType.CTe)]}
        generatedAt="2026-11-10T17:56:00.000Z"
      />
    );
    expect(
      screen.getByText('Na leitura de 10/11 às 14:56, 2 de 2 serviços estavam no ar')
    ).toBeInTheDocument();
  });

  it('conta a última queda pelo dia de Brasília', () => {
    // 00h30 em Brasília: uma queda às 15h do dia anterior é "ontem", não "hoje".
    const now = Date.parse('2026-12-16T03:30:00Z');
    const { rerender } = render(
      <UfHero
        {...base}
        now={now}
        loading={false}
        services={[svc(DocumentType.NFe)]}
        lastIncidentAt={Date.parse('2026-12-15T18:00:00Z')}
      />
    );
    expect(kpi('Última queda')).toHaveTextContent('ontem');
    rerender(
      <UfHero
        {...base}
        now={now}
        loading={false}
        services={[svc(DocumentType.NFe)]}
        lastIncidentAt={Date.parse('2026-12-16T03:05:00Z')}
      />
    );
    expect(kpi('Última queda')).toHaveTextContent('há 25 min');
  });

  it('guarda o desenho com esqueletos enquanto carrega, sem "n/d"', () => {
    render(<UfHero {...base} loading services={[]} nfeContingency={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando o status ao vivo…');
    for (const label of ['Serviços no ar', 'Tempo médio de acesso', 'Última queda']) {
      expect(kpi(label)).toHaveTextContent('Carregando…');
      expect(kpi(label)).not.toHaveTextContent('n/d');
    }
    expect(kpi('Contingência da NF-e')).toHaveTextContent('Sem SVC');
  });

  it('diz quando não houve queda nos últimos 90 dias', () => {
    render(
      <UfHero {...base} loading={false} services={[svc(DocumentType.NFe)]} lastIncidentAt={null} />
    );
    expect(kpi('Última queda')).toHaveTextContent('Nenhuma em 90 dias');
  });

  it('com o registro mais novo que 90 dias, diz desde quando ele vale', () => {
    render(
      <UfHero
        {...base}
        loading={false}
        services={[svc(DocumentType.NFe)]}
        lastIncidentAt={null}
        incidentPeriod="desde 14/12"
      />
    );
    expect(kpi('Última queda')).toHaveTextContent('Nenhuma desde 14/12');
    expect(document.body).not.toHaveTextContent('90 dias');
  });
});
