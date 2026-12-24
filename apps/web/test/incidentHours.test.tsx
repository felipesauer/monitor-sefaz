import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { Incident } from '../src/lib/incidents.js';
import { incidentHours, peakHour } from '../src/lib/incidentHours.js';
import { IncidentHoursCard } from '../src/components/IncidentHoursCard.js';

/** Uma ocorrência que começou na hora `h` (Brasília, UTC-3) do dia 10/12. */
function at(h: number, ufs: string[], authorizer = 'SVRS'): Incident {
  const start = Date.parse(`2026-12-10T${String((h + 3) % 24).padStart(2, '0')}:10:00.000Z`);
  return { document: 'NFe', authorizer, ufs, state: 'DOWN', start, end: start + 600_000 };
}

describe('incidentHours', () => {
  it('conta pela hora de Brasília em que a queda começou', () => {
    const hours = incidentHours([at(14, ['AC', 'AL']), at(14, ['SP'], 'SP'), at(0, ['MT'], 'MT')]);
    expect(hours.total).toBe(3);
    expect(hours.national[14]).toBe(2);
    expect(hours.national[0]).toBe(1);
    expect(hours.byUf.get('AC')?.[14]).toBe(1);
    expect(hours.byUf.get('MT')?.[0]).toBe(1);
    expect(hours.byUf.has('RJ')).toBe(false);
  });

  it('a queda do SVRS conta uma vez no Brasil e uma em cada estado', () => {
    const hours = incidentHours([at(9, ['AC', 'AL', 'AP'])]);
    expect(hours.national[9]).toBe(1);
    expect([...hours.byUf.keys()]).toEqual(['AC', 'AL', 'AP']);
  });

  it('deixa de fora as que começaram antes do período', () => {
    const old = at(9, ['AC']);
    expect(incidentHours([old], old.start + 1).total).toBe(0);
  });

  it('a hora de pico é a com mais; no empate, a primeira; sem nada, null', () => {
    expect(peakHour([0, 2, 5, 5, ...Array(20).fill(0)])).toBe(2);
    expect(peakHour(Array(24).fill(0))).toBeNull();
  });
});

describe('IncidentHoursCard', () => {
  it('diz a hora com mais quedas e mostra os estados, do que mais caiu ao que menos caiu', () => {
    render(
      <IncidentHoursCard
        since={Date.parse('2026-12-01T12:00:00.000Z')}
        incidents={[at(14, ['AC', 'AL']), at(14, ['AL'], 'AL'), at(8, ['SP'], 'SP')]}
      />
    );
    const region = screen.getByRole('region', { name: 'Horário em que mais cai' });
    expect(
      within(region).getByText(
        'No Brasil, a hora com mais quedas é 14h: 2 das 3 começaram entre 14h e 15h.'
      )
    ).toBeInTheDocument();
    expect(within(region).getByText(/desde 1 de dezembro/)).toBeInTheDocument();
    const list = within(region).getByRole('list', { name: 'Quedas por hora em cada estado' });
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['AL', 'AC', 'SP']);
    expect(links[0]).toHaveAttribute('href', '/sefaz-al/');
    expect(
      within(list).getByRole('img', { name: 'Alagoas: 2 quedas, a maior parte às 14h (2)' })
    ).toBeInTheDocument();
  });

  it('sem queda no período, diz isso e não desenha o gráfico', () => {
    render(<IncidentHoursCard since={0} incidents={[]} />);
    expect(screen.getByText('Nenhuma queda registrada no período.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
