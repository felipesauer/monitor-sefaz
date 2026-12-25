import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MonthlyReportsFileDTO } from '@monitor-sefaz/contracts';
import {
  coversWholeMonth,
  daysInMonth,
  incidentDurationMs,
  latestNfseReport,
  monthName,
  monthTitle,
  nextReport,
  renderReportsFeed,
  reportHeadline,
  reportNeighbors,
  shortDay,
  uptimePercent,
} from '../src/lib/reports.js';
import { ReportsPage } from '../src/pages/ReportsPage.js';
import { unmarked } from './colorOnly.js';
import { reportFixture, reportsFileFixture } from './reportsFixture.js';

// Os relatórios vêm pré-carregados no cache; o resto dos fetches nunca resolve.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

function renderPage(month: string | null, file: MonthlyReportsFileDTO | null) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['monthly-reports'], file);
  return render(
    <QueryClientProvider client={client}>
      <ReportsPage month={month} />
    </QueryClientProvider>
  );
}

/** AC e SP em 100,00% e MT atrás. */
function tiedReport() {
  const report = reportFixture();
  const [sp, mt] = report.ufs;
  return { ...report, ufs: [{ ...sp!, uf: 'AC' as const }, sp!, mt!] };
}

describe('lib/reports', () => {
  it('escreve o mês por extenso', () => {
    expect(monthName('2026-11')).toBe('novembro de 2026');
    expect(monthTitle('2027-03')).toBe('Março de 2027');
    expect(shortDay('2026-11-09')).toBe('09/11');
  });

  it('conta os dias do mês e diz se o relatório cobriu todos', () => {
    expect(daysInMonth('2026-11')).toBe(30);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(coversWholeMonth(reportFixture('2026-11'))).toBe(false);
    expect(coversWholeMonth(reportFixture('2026-12', { days: 31 }))).toBe(true);
  });

  it('diz o próximo relatório pelo mês de Brasília', () => {
    expect(nextReport(Date.parse('2026-12-16T15:00:00Z'))).toEqual({
      month: '2026-12',
      publishOn: '01/01/2027',
    });
    // 1º de março às 01:00 UTC ainda é fevereiro em Brasília.
    expect(nextReport(Date.parse('2027-03-01T01:00:00Z'))).toEqual({
      month: '2027-02',
      publishOn: '01/03/2027',
    });
  });

  it('calcula a parcela no ar e deixa sem valor o que não teve leitura', () => {
    expect(uptimePercent([99, 100])).toBe(99);
    expect(uptimePercent([0, 0])).toBeNull();
  });

  it('conta a ocorrência que não voltou até o fim do mês, em Brasília', () => {
    const open = {
      ...reportFixture().longestIncidents[0]!,
      start: '2026-11-30T23:00:00.000Z',
      end: null,
    };
    // Fecha em 01/12 00:00 de Brasília (03:00 UTC): 4 horas.
    expect(incidentDurationMs(open, '2026-11')).toBe(4 * 3_600_000);
    // Dezembro fecha na virada do ano.
    const december = { ...open, start: '2026-12-31T20:00:00.000Z' };
    expect(incidentDurationMs(december, '2026-12')).toBe(7 * 3_600_000);
  });

  it('acha os meses vizinhos com relatório', () => {
    const file = reportsFileFixture(['2026-11', '2027-01', '2026-12']);
    expect(reportNeighbors(file, '2026-12')).toEqual({ previous: '2026-11', next: '2027-01' });
    expect(reportNeighbors(file, '2026-11')).toEqual({ previous: null, next: '2026-12' });
  });

  it('resume o mês numa frase', () => {
    expect(reportHeadline(reportFixture())).toBe(
      'Em novembro de 2026, os webservices da SEFAZ ficaram 99,90% do tempo no ar, com 2 ocorrências. A UF mais disponível foi SP e a menos, MT.'
    );
  });

  it('num empate, diz quantos estados em vez de citar o primeiro', () => {
    expect(reportHeadline(tiedReport())).toBe(
      'Em novembro de 2026, os webservices da SEFAZ ficaram 99,90% do tempo no ar, com 2 ocorrências. Mais disponível: 2 estados empatados. Menos disponível: MT.'
    );
  });

  it('com todos os estados empatados, diz isso', () => {
    const report = tiedReport();
    expect(reportHeadline({ ...report, ufs: report.ufs.slice(0, 2) })).toMatch(
      /Todos os estados empataram\.$/
    );
  });

  it('gera o feed dos relatórios, do mais recente ao mais antigo, escapando o texto', () => {
    const xml = renderReportsFeed(
      reportsFileFixture(['2026-11', '2026-12']),
      'https://exemplo.com.br/'
    );
    expect(xml).toContain('<atom:link href="https://exemplo.com.br/relatorios/feed.xml"');
    expect(xml.indexOf('dezembro de 2026')).toBeLessThan(xml.indexOf('novembro de 2026'));
    expect(xml).toContain(
      '<guid isPermaLink="true">https://exemplo.com.br/relatorios/2026-11/</guid>'
    );
  });
});

describe('ReportsPage', () => {
  it('lista os meses, do mais recente ao mais antigo', () => {
    renderPage(null, reportsFileFixture(['2026-11', '2026-12']));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Relatórios mensais da SEFAZ' })
    ).toBeInTheDocument();
    const months = within(screen.getByRole('region', { name: 'Meses' })).getAllByRole('heading', {
      level: 3,
    });
    expect(months.map((h) => h.textContent)).toEqual(['Dezembro de 2026', 'Novembro de 2026']);
    expect(screen.getByRole('link', { name: /Novembro de 2026/ })).toHaveAttribute(
      'href',
      '/relatorios/2026-11/'
    );
    expect(screen.getByRole('link', { name: 'Receber os relatórios por RSS' })).toHaveAttribute(
      'href',
      '/relatorios/feed.xml'
    );
  });

  it('sem relatório ainda, diz qual é o primeiro e quando sai, sem a faixa de n/d', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z'));
    try {
      renderPage(null, { v: 1, months: [] });
      expect(
        screen.getByText(/O primeiro, de dezembro de 2026, sai em\s+01\/01\/2027/)
      ).toBeInTheDocument();
      expect(screen.queryByText('Meses publicados')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('com empate no primeiro lugar, dá a mesma posição e conta os empatados', () => {
    renderPage('2026-11', { v: 1, months: [tiedReport()] });
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([
      '1',
      '1',
      '3',
    ]);
    const kpi = (label: string) => screen.getByText(label).parentElement!;
    expect(kpi('Mais disponível')).toHaveTextContent('2 estados empatados');
    expect(kpi('Mais disponível')).toHaveTextContent('100,00%');
    expect(kpi('Menos disponível')).toHaveTextContent('Mato Grosso');
  });

  it('mostra o mês: geral, por documento, por estado e as ocorrências mais longas', () => {
    renderPage('2026-11', reportsFileFixture(['2026-11']));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Relatório de novembro de 2026' })
    ).toBeInTheDocument();
    expect(screen.getByText(/O monitoramento cobriu de 11\/11 a 30\/11/)).toBeInTheDocument();
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByRole('rowheader')).toHaveTextContent('São Paulo');
    expect(within(rows[2]!).getByRole('rowheader')).toHaveTextContent('Mato Grosso');
    const longest = screen.getByRole('region', { name: 'Ocorrências mais longas' });
    expect(unmarked(longest)).toEqual([]);
    expect(within(longest).getByText(/NF-e em/)).toBeInTheDocument();
    expect(within(longest).getByText('2 h 30 min')).toBeInTheDocument();
  });

  it('mês sem relatório leva de volta aos meses publicados', () => {
    renderPage('2026-08', reportsFileFixture(['2026-11']));
    expect(screen.getByText(/Não há relatório de agosto de 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver os meses publicados' })).toHaveAttribute(
      'href',
      '/relatorios/'
    );
  });

  it('com a NFS-e Nacional no relatório, mostra a parte dela', () => {
    const file: MonthlyReportsFileDTO = {
      v: 1,
      months: [
        reportFixture('2026-11', {
          nfse: [
            {
              id: 'sefin',
              name: 'Sefin Nacional',
              uptime: [9_990, 10_000],
              incidents: 1,
              days: 30,
            },
            {
              id: 'adn',
              name: 'ADN (Ambiente de Dados Nacional)',
              uptime: [10_000, 10_000],
              incidents: 0,
              days: 12,
            },
          ],
        }),
      ],
    };
    renderPage('2026-11', file);
    const section = screen.getByRole('region', { name: 'NFS-e Nacional' });
    expect(within(section).getByText('Emissão (Sefin Nacional)')).toBeInTheDocument();
    expect(within(section).getByText('99,90%')).toBeInTheDocument();
    expect(within(section).getByText('1 queda, mês inteiro medido')).toBeInTheDocument();
    expect(within(section).getByText('nenhuma queda, 12 de 30 dias medidos')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'A NFS-e Nacional agora' })).toHaveAttribute(
      'href',
      '/nfse-nacional/'
    );
  });

  it('sem a NFS-e no relatório (meses antigos), não mostra a parte dela', () => {
    renderPage('2026-11', reportsFileFixture(['2026-11']));
    expect(screen.queryByRole('region', { name: 'NFS-e Nacional' })).toBeNull();
  });
});

describe('latestNfseReport', () => {
  it('acha o mês mais novo com a NFS-e', () => {
    const nfse = [
      { id: 'sefin', name: 'Sefin', uptime: [1, 1] as [number, number], incidents: 0, days: 1 },
    ];
    const file: MonthlyReportsFileDTO = {
      v: 1,
      months: [
        reportFixture('2026-10', { nfse }),
        reportFixture('2026-11', { nfse }),
        reportFixture('2026-12'),
      ],
    };
    expect(latestNfseReport(file)?.month).toBe('2026-11');
    expect(latestNfseReport(reportsFileFixture(['2026-11']))).toBeNull();
    expect(latestNfseReport(null)).toBeNull();
  });
});
