import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Incident } from '../src/lib/incidents.js';
import { incidentsCsv, incidentsPerDay, mostAffectedUf } from '../src/lib/incidentArchive.js';
import { IncidentDayChart } from '../src/components/IncidentDayChart.js';

const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-12-15T15:00:00.000Z');

const incident = (over: Partial<Incident>): Incident => ({
  document: 'NFe',
  authorizer: 'SVRS',
  ufs: ['RS'],
  state: 'DOWN',
  start: at('2026-12-14T12:00:00.000Z'),
  end: at('2026-12-14T12:40:00.000Z'),
  ...over,
});

const list = [
  incident({}),
  incident({
    state: 'SLOWDOWN',
    ufs: ['RS', 'SC'],
    start: at('2026-12-14T18:00:00.000Z'),
    end: at('2026-12-14T18:25:00.000Z'),
  }),
  incident({ authorizer: 'MT', ufs: ['MT'], start: at('2026-12-15T10:00:00.000Z'), end: null }),
  // Começou antes da janela de 3 dias: conta no primeiro dia.
  incident({ start: at('2026-12-01T10:00:00.000Z'), end: at('2026-12-13T10:00:00.000Z') }),
];

describe('incidentsPerDay', () => {
  it('conta cada ocorrência no dia em que começou, por tipo', () => {
    expect(incidentsPerDay(list, NOW, 3)).toEqual([
      { key: '2026-12-13', label: '13/12', down: 1, slow: 0 },
      { key: '2026-12-14', label: '14/12', down: 1, slow: 1 },
      { key: '2026-12-15', label: '15/12', down: 1, slow: 0 },
    ]);
  });
});

describe('mostAffectedUf', () => {
  it('acha a UF que mais aparece, e nada sem ocorrência', () => {
    expect(mostAffectedUf(list)).toEqual({ uf: 'RS', count: 3 });
    expect(mostAffectedUf([])).toBeNull();
  });
});

describe('incidentsCsv', () => {
  it('começa com a marca de UTF-8, para o Excel não trocar os acentos', () => {
    expect(incidentsCsv(list, NOW).startsWith('\uFEFFinicio;')).toBe(true);
  });

  it('sai com cabeçalho, horário de Brasília e fim vazio para a que segue aberta', () => {
    const csv = incidentsCsv(list.slice(1, 3), NOW).trim().split('\n');
    expect(csv[0]).toBe('inicio;fim;duracao_min;documento;autorizador;estado;ufs');
    expect(csv[1]).toBe('2026-12-14 15:00;2026-12-14 15:25;25;NFe;SVRS;instável;RS SC');
    expect(csv[2]).toBe('2026-12-15 07:00;;300;NFe;MT;fora do ar;MT');
  });
});

describe('IncidentDayChart', () => {
  it('resume o período para quem não vê o gráfico', () => {
    render(<IncidentDayChart days={incidentsPerDay(list, NOW, 3)} />);
    expect(
      screen.getByRole('img', {
        name: '4 ocorrências em 3 dias; o dia com mais foi 14/12, com 2.',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('hoje')).toBeInTheDocument();
  });
});
