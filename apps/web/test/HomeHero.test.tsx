import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { ServiceStatusDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import { HomeHero, heroText } from '../src/components/HomeHero.js';

const summary = (over: Partial<SummaryDTO>): SummaryDTO =>
  ({
    total: 216,
    operational: 216,
    failing: 0,
    availability: 100,
    avgLatencyMs: 850,
    ...over,
  }) as SummaryDTO;

const down: ServiceStatusDTO = {
  id: 'NFe:AM',
  document: 'NFe',
  uf: 'AM',
  authorizer: 'AM',
  environment: 'production',
  state: 'DOWN',
  cStat: 109,
  xMotivo: null,
  latencyMs: null,
  error: null,
  checkedAt: '2026-12-15T00:00:00.000Z',
};

describe('HomeHero', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('com a leitura de mais de 30 minutos, não diz que está tudo no ar nem "Ao vivo"', () => {
    const at = Date.parse('2026-11-10T17:56:00Z');
    vi.useFakeTimers({ now: at + 42 * 86_400_000 });
    render(<HomeHero summary={summary({})} generatedAt={new Date(at).toISOString()} />);
    expect(screen.getByText('Dados desatualizados')).toBeInTheDocument();
    expect(screen.queryByText('Ao vivo')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Sem leitura nova da SEFAZ há 42 dias' })
    ).toBeInTheDocument();
    expect(screen.getByText(/O que aparece abaixo é de 10\/11 às 14:56/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Todos os serviços da SEFAZ estão operando');
    expect(document.body).not.toHaveTextContent('Todos os estados operando');
  });

  it('até 29 minutos, segue ao vivo', () => {
    const at = Date.parse('2026-12-15T15:00:00Z');
    vi.useFakeTimers({ now: at + 29 * 60_000 });
    render(<HomeHero summary={summary({})} generatedAt={new Date(at).toISOString()} />);
    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
  });

  it('passa para desatualizado sozinho, com a página aberta', () => {
    const at = Date.parse('2026-12-15T15:00:00Z');
    vi.useFakeTimers({ now: at + 29 * 60_000 });
    render(<HomeHero summary={summary({})} generatedAt={new Date(at).toISOString()} />);
    act(() => vi.advanceTimersByTime(75_000));
    expect(screen.getByText('Dados desatualizados')).toBeInTheDocument();
  });

  it('diz que está tudo no ar e mostra os quatro números', () => {
    render(<HomeHero summary={summary({})} />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Todos os serviços da SEFAZ estão operando' })
    ).toBeInTheDocument();
    expect(screen.getByText('Serviços no ar').nextSibling).toHaveTextContent('216 / 216');
    expect(screen.getByText('Tempo médio de acesso').nextSibling).toHaveTextContent('850 ms');
    const problem = screen.getByText('Com problema agora').nextSibling;
    expect(problem).toHaveTextContent('Nenhum');
    expect(problem?.nextSibling).toHaveTextContent('Todos os estados operando');
  });

  it('dá a cada número o seu contexto a partir do histórico', () => {
    const end = Date.parse('2026-12-15T15:00:00Z');
    vi.useFakeTimers({ now: end });
    const at = (h: number) => new Date(end - h * 3_600_000).toISOString();
    const point = (h: number, state: string, latencyMs: number) => ({
      timestamp: at(h),
      state,
      cStat: null,
      latencyMs,
    });
    const series = {
      // Ontem (dia 14 em Brasília), 20 h atrás, caiu uma vez; hoje tudo no ar.
      'NFe:SP': [
        point(20, 'DOWN', 900),
        point(2, 'OPERATIONAL', 400),
        point(1, 'OPERATIONAL', 600),
      ],
      'CTe:MT': [point(20, 'OPERATIONAL', 300), point(1, 'OPERATIONAL', 200)],
    } as never;
    render(
      <HomeHero summary={summary({})} series={series} generatedAt={new Date(end).toISOString()} />
    );
    const up = screen.getByText('Serviços no ar').parentElement!;
    // A queda de 20 h atrás entra na conta das 24 h, como na barra de horas.
    expect(up).toHaveTextContent('1 com problema em 24 h');
    expect(
      screen.getByRole('img', { name: 'Pior estado de cada hora nas últimas 24 horas' })
    ).toBeInTheDocument();
    const availability = screen.getByText('Disponibilidade agora').parentElement!;
    expect(availability).toHaveTextContent('Hoje 100%, 50 pp acima de ontem');
    const latency = screen.getByText('Tempo médio de acesso').parentElement!;
    expect(latency).toHaveTextContent('7 dias: 480 ms');
  });

  it('liga os estados com problema agora às páginas deles', () => {
    render(
      <HomeHero
        summary={summary({ operational: 215, failing: 1, availability: 99.5 })}
        services={[down]}
      />
    );
    const problem = screen.getByText('Com problema agora').parentElement!;
    expect(problem.querySelector('a')).toHaveAttribute(
      'href',
      expect.stringContaining('sefaz-am/')
    );
  });

  it('conta os serviços com problema e diz quais são', () => {
    render(
      <HomeHero
        summary={summary({ operational: 215, failing: 1, availability: 99.5 })}
        services={[down]}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Operação parcial: 1 serviço com problema' })
    ).toBeInTheDocument();
    expect(screen.getByText('NF-e/AM')).toBeInTheDocument();
  });

  it('enquanto carrega, guarda o lugar com o mesmo desenho', () => {
    render(<HomeHero />);
    expect(
      screen.getByRole('heading', { name: 'Lendo o status ao vivo da SEFAZ' })
    ).toBeInTheDocument();
    const kpi = screen.getByText('Disponibilidade agora').nextSibling;
    expect(kpi).toHaveTextContent('Carregando…');
    expect(kpi).not.toHaveTextContent('n/d');
  });

  it('no modo TV deixa de fora o texto de apresentação', () => {
    render(<HomeHero summary={summary({})} tv />);
    expect(screen.queryByText(/Autorização de NF-e/)).toBeNull();
  });

  it('diz sob o título o que o status quer dizer, como no protótipo', () => {
    render(<HomeHero summary={summary({})} />);
    expect(
      screen.getByText(
        'Autorização de NF-e, NFC-e, CT-e, MDF-e e demais documentos funcionando em todas as UFs.'
      )
    ).toBeInTheDocument();
  });

  it('a frase conta os estados com problema', () => {
    expect(heroText('warn', 1)).toBe(
      '1 estado com algum documento fora do normal. Nos demais, a autorização segue funcionando.'
    );
    expect(heroText('bad', 9)).toMatch(/^Falhas em 9 estados ao mesmo tempo\./);
    expect(heroText('loading', 0)).toMatch(/^Acompanhe em tempo real/);
  });
});
