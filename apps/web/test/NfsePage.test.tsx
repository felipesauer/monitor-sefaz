import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MonthlyReportsFileDTO, NfseFileDTO, NfseServiceDTO } from '@monitor-sefaz/contracts';
import { reportFixture } from './reportsFixture.js';
import { unmarked } from './colorOnly.js';
import { NfsePage } from '../src/pages/NfsePage.js';

// O nfse.json vem pré-carregado no cache; o resto dos fetches nunca resolve.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

const STEP = 15 * 60_000;

function api(
  id: string,
  name: string,
  over: Partial<NfseServiceDTO> = {},
  environment: NfseServiceDTO['environment'] = 'producao'
): NfseServiceDTO {
  return {
    id,
    name,
    role: `Papel da ${name}.`,
    environment,
    url: `https://${id}.exemplo/docs`,
    status: 'online',
    httpStatus: 200,
    handshakeMs: 180,
    responseMs: 420,
    since: new Date(Date.now() - 90 * 60_000).toISOString(),
    uptime24h: 1,
    uptime7d: 0.99876,
    strip: 'o'.repeat(92) + '--so',
    latency: Array.from({ length: 96 }, () => 420),
    ...over,
  };
}

function file(services: NfseServiceDTO[], measuredAgoMs = 0): NfseFileDTO {
  const measured = Date.now() - measuredAgoMs;
  const end = Math.floor(measured / STEP) * STEP + STEP;
  return {
    v: 1,
    measuredAt: new Date(measured).toISOString(),
    start: new Date(end - 96 * STEP).toISOString(),
    stepMinutes: 15,
    services,
  };
}

function renderPage(data: NfseFileDTO | null, reports?: MonthlyReportsFileDTO) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(['nfse'], data);
  if (reports) client.setQueryData(['monthly-reports'], reports);
  return render(
    <QueryClientProvider client={client}>
      <NfsePage />
    </QueryClientProvider>
  );
}

/** A frase do topo (o cabeçalho tem outro role=status, o da atualização). */
const headline = () => document.querySelector<HTMLElement>('main p[role="status"]')!;

const kpi = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!;

describe('NfsePage', () => {
  it('com tudo no ar, mostra os KPIs, a frase do topo e um cartão por API de produção', () => {
    renderPage(
      file([api('sefin', 'Sefin Nacional'), api('adn', 'ADN (Ambiente de Dados Nacional)')])
    );

    expect(kpi('Emissão (Sefin)')).toHaveTextContent('No ar');
    expect(kpi('Emissão (Sefin)')).toHaveTextContent('resposta em 420 ms');
    expect(kpi('ADN no ar em 7 dias')).toHaveTextContent('99,87%');
    expect(kpi('ADN no ar em 7 dias')).toHaveTextContent('24 h: 100,00%');
    expect(headline()).toHaveTextContent('Emissão e consulta responderam na última medição.');

    const production = screen.getByRole('region', { name: 'Produção' });
    const cards = within(production).getAllByRole('article');
    expect(cards).toHaveLength(2);
    const sefin = within(production).getByRole('article', { name: 'Sefin Nacional' });
    expect(sefin).toHaveTextContent('No ar desde');
    expect(sefin).toHaveTextContent('HTTP 200');
    expect(within(sefin).getByRole('link', { name: 'Página medida' })).toHaveAttribute(
      'href',
      'https://sefin.exemplo/docs'
    );
    // 96 faixas: 2 sem medida, uma lenta e as outras no ar.
    const strip = within(sefin).getByRole('img', { name: /Últimas 24 horas de Sefin Nacional/ });
    expect(strip).toHaveAccessibleName(
      'Últimas 24 horas de Sefin Nacional em faixas de 15 minutos, 2 sem medida'
    );
    expect(unmarked(document.querySelector('main')!)).toEqual([]);
    const cells = [...strip.children].map((c) => c.getAttribute('data-state'));
    expect(cells).toHaveLength(96);
    expect(cells.slice(-4)).toEqual(['EMPTY', 'EMPTY', 'SLOWDOWN', 'OPERATIONAL']);
    expect(screen.queryByRole('region', { name: 'Produção restrita (testes)' })).toBeNull();
    expect(screen.queryByText(/Sem medição nova/)).toBeNull();
  });

  it('com a Sefin fora, dá o motivo, o tom de erro e "Fora desde"', () => {
    renderPage(
      file([
        api('sefin', 'Sefin Nacional', {
          status: 'offline',
          httpStatus: null,
          handshakeMs: null,
          responseMs: null,
          detail: 'sem resposta em 15 s',
          uptime24h: null,
        }),
        api('adn', 'ADN (Ambiente de Dados Nacional)'),
      ])
    );
    expect(kpi('Emissão (Sefin)')).toHaveTextContent('Fora do ar');
    expect(kpi('Emissão (Sefin)')).toHaveTextContent('sem resposta em 15 s');
    expect(kpi('Sefin no ar em 7 dias')).toHaveTextContent('24 h: n/d');
    expect(headline()).toHaveTextContent('Sefin Nacional não respondeu na última medição.');
    const sefin = screen.getByRole('article', { name: 'Sefin Nacional' });
    expect(sefin).toHaveTextContent('Fora do ar: sem resposta em 15 s.');
    expect(sefin).toHaveTextContent('Fora desde');
    expect(sefin).not.toHaveTextContent('HTTP');
    expect(within(sefin).getByText('Resposta').nextElementSibling).toHaveTextContent('n/d');
  });

  it('sem leitura na rodada, diz isso em vez de fora do ar ou no ar', () => {
    const unread = {
      unread: true,
      httpStatus: null,
      handshakeMs: null,
      responseMs: null,
      detail: 'a coleta não conseguiu conectar, mas uma sonda no Brasil alcançou o servidor',
    };
    renderPage(
      file([
        api('sefin', 'Sefin Nacional', { ...unread, status: 'offline' }),
        api('adn', 'ADN (Ambiente de Dados Nacional)', { ...unread, since: null }),
      ])
    );
    expect(kpi('Emissão (Sefin)')).toHaveTextContent('Sem leitura');
    expect(kpi('Emissão (Sefin)')).not.toHaveTextContent('Fora do ar');
    expect(kpi('Consulta (ADN)')).toHaveTextContent('Sem leitura');
    expect(headline()).toHaveTextContent('Sem leitura da NFS-e Nacional na última medição');
    const sefin = screen.getByRole('article', { name: 'Sefin Nacional' });
    expect(within(sefin).getByText('Sem leitura')).toBeInTheDocument();
    expect(sefin).toHaveTextContent('Sem leitura: a coleta não conseguiu conectar');
    expect(sefin).toHaveTextContent('Última leitura: fora do ar desde');
    expect(sefin).not.toHaveTextContent('Fora desde');
    const adn = screen.getByRole('article', { name: /^ADN/ });
    expect(adn).toHaveTextContent('Ainda sem nenhuma leitura');
    expect(adn).not.toHaveTextContent('No ar desde');
  });

  it('a API lenta aparece na frase do topo e a de testes fica numa seção à parte', () => {
    renderPage(
      file([
        api('sefin', 'Sefin Nacional'),
        api('adn', 'ADN (Ambiente de Dados Nacional)', { status: 'slow', responseMs: 6200 }),
        api(
          'adn-restrita',
          'ADN (Ambiente de Dados Nacional)',
          { since: null },
          'producao-restrita'
        ),
      ])
    );
    expect(headline()).toHaveTextContent('ADN respondeu devagar na última medição.');
    expect(kpi('Consulta (ADN)')).toHaveTextContent('Lenta');
    const restricted = screen.getByRole('region', { name: 'Produção restrita (testes)' });
    const card = within(restricted).getByRole('article');
    expect(card).toHaveTextContent('Primeira medição');
  });

  it('com a medição velha, avisa e para de contar o tempo nela', () => {
    const measuredAgo = 5 * 60 * 60_000;
    const since = new Date(Date.now() - measuredAgo - 20 * 60_000).toISOString();
    renderPage({
      ...file([api('sefin', 'Sefin Nacional', { since })], measuredAgo),
      incidents: [{ id: 'adn', name: 'ADN', start: since, end: null }],
    });
    expect(screen.getByText(/Sem medição nova há 5 h/)).toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveTextContent('até a última medição (20 min)');
    expect(screen.getByText(/ainda sem voltar/).closest('li')).toHaveTextContent(/20 min$/);
    expect(document.body).not.toHaveTextContent('5 h 20 min');
  });

  it('sem o nfse.json, explica que a medição sai na próxima coleta', () => {
    renderPage(null);
    expect(
      screen.getByText(
        'Ainda não há medição da NFS-e Nacional. Ela aparece depois da próxima coleta.'
      )
    ).toBeInTheDocument();
    expect(kpi('Emissão (Sefin)')).toHaveTextContent('n/d');
    expect(document.querySelector('main p[role="status"]')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Como medimos' })).toBeInTheDocument();
  });

  it('lista as quedas da semana, com a que segue aberta, e o RSS delas', () => {
    const now = Date.now();
    const iso = (agoMin: number) => new Date(now - agoMin * 60_000).toISOString();
    renderPage({
      ...file([api('sefin', 'Sefin Nacional', { status: 'offline', responseMs: null })]),
      incidents: [
        { id: 'sefin', name: 'Sefin Nacional', start: iso(20), end: null },
        { id: 'adn', name: 'ADN (Ambiente de Dados Nacional)', start: iso(300), end: iso(265) },
      ],
    });
    const section = screen.getByRole('region', { name: 'Quedas nos últimos 7 dias' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Sefin Nacional fora do ar desde .*, ainda sem voltar/);
    expect(rows[0]).toHaveTextContent('20 min');
    expect(rows[1]).toHaveTextContent(/^ADN fora do ar de .* às .*35 min$/);
    expect(within(rows[1]!).getByRole('link', { name: /^Ver registro de ADN, / })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/ocorrencia\/#NFSe-adn-\d{8}T\d{4}Z$/)
    );
    expect(within(section).getByRole('link', { name: /RSS das quedas da NFS-e/ })).toHaveAttribute(
      'href',
      '/nfse-nacional/feed.xml'
    );
    expect(
      screen.getByRole('region', { name: 'Avisos da NFS-e Nacional no navegador' })
    ).toBeInTheDocument();
  });

  it('sem queda na semana, diz isso', () => {
    renderPage({ ...file([api('sefin', 'Sefin Nacional')]), incidents: [] });
    expect(
      screen.getByText('Nenhuma queda da Sefin Nacional ou do ADN nos últimos 7 dias.')
    ).toBeInTheDocument();
  });

  it('com relatório do mês fechado, mostra a Sefin e o ADN no mês e o link do relatório', () => {
    renderPage(file([api('sefin', 'Sefin Nacional'), api('adn', 'ADN')]), {
      v: 1,
      months: [
        reportFixture('2026-11', {
          nfse: [
            { id: 'sefin', name: 'Sefin Nacional', uptime: [995, 1_000], incidents: 2, days: 30 },
          ],
        }),
      ],
    });
    const section = screen.getByRole('region', { name: 'No mês: novembro de 2026' });
    expect(within(section).getByText('99,50%')).toBeInTheDocument();
    expect(within(section).getByText('2 quedas, mês inteiro medido')).toBeInTheDocument();
    expect(
      within(section).getByRole('link', { name: 'Relatório completo de novembro de 2026' })
    ).toHaveAttribute('href', '/relatorios/2026-11/');
  });

  it('sem relatório com a NFS-e, não mostra a parte do mês', () => {
    renderPage(file([api('sefin', 'Sefin Nacional')]));
    expect(screen.queryByRole('region', { name: /No mês/ })).toBeNull();
  });
});
