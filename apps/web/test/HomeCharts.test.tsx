import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { HistoryPointDTO } from '@monitor-sefaz/contracts';
import { DocTimelineCard, ProblemsCard } from '../src/components/HomeCharts.js';
import { MapDetail } from '../src/components/MapDetail.js';
import { AttentionNow } from '../src/components/BrazilMap.js';
import { RecentIncidents } from '../src/components/RecentIncidents.js';
import { formatWeekdayHour } from '../src/lib/time.js';

const end = Date.parse('2026-11-11T12:00:00Z');
const at = (minutesAgo: number, state: HistoryPointDTO['state']): HistoryPointDTO => ({
  timestamp: new Date(end - minutesAgo * 60_000).toISOString(),
  state,
  cStat: null,
  latencyMs: 200,
});

const svc = (document: string, uf: string, state = 'OPERATIONAL') =>
  ({
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 300,
    error: null,
    checkedAt: '2026-11-11T00:00:00Z',
  }) as never;

describe('DocTimelineCard ("Por documento")', () => {
  it('no celular dobra do quinto documento em diante, menos os que tiveram problema', () => {
    const docs = [
      DocumentType.NFe,
      DocumentType.NFCe,
      DocumentType.CTe,
      DocumentType.MDFe,
      DocumentType.DCe,
      DocumentType.BPe,
    ];
    render(
      <DocTimelineCard
        end={end}
        documents={docs}
        series={{
          'DCe:SP': [at(60, 'OPERATIONAL'), at(30, 'DOWN'), at(5, 'OPERATIONAL')],
          'BPe:SP': [at(60, 'OPERATIONAL'), at(5, 'OPERATIONAL')],
        }}
      />
    );
    expect(screen.getByRole('row', { name: /DC-e/ })).not.toHaveClass('max-sm:hidden');
    expect(screen.getByRole('row', { name: /BP-e/ })).toHaveClass('max-sm:hidden');
    expect(screen.getByRole('row', { name: /MDF-e/ })).not.toHaveClass('max-sm:hidden');
    const more = screen.getByRole('button', { name: 'Ver os 6 documentos' });
    expect(more).toHaveClass('sm:hidden');
    fireEvent.click(more);
    expect(screen.getByRole('row', { name: /BP-e/ })).not.toHaveClass('max-sm:hidden');
    expect(screen.getByRole('button', { name: 'Ver menos' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('com até quatro documentos não mostra o botão', () => {
    render(<DocTimelineCard end={end} documents={[DocumentType.NFe, DocumentType.CTe]} />);
    expect(screen.queryByRole('button', { name: /Ver os/ })).toBeNull();
  });

  it('ocupa a largura toda da coluna, mesmo dentro de um contêiner flex', () => {
    render(<DocTimelineCard end={end} documents={[DocumentType.NFe]} />);
    const card = screen.getByRole('region', { name: 'Por documento' });
    expect(card.className).toMatch(/\bw-full\b/);
  });

  it('mostra 24 blocos de 1 hora e a disponibilidade de cada documento', () => {
    render(
      <DocTimelineCard
        end={end}
        documents={[DocumentType.NFe, DocumentType.CTe]}
        series={{
          'NFe:SP': [at(60, 'OPERATIONAL'), at(30, 'DOWN'), at(5, 'OPERATIONAL')],
          'CTe:SP': [at(60, 'OPERATIONAL'), at(5, 'OPERATIONAL')],
        }}
      />
    );
    const nfe = screen.getByRole('row', { name: /NF-e/ });
    expect(nfe).toHaveTextContent('66,7%');
    expect(
      within(nfe).getByRole('img', { name: 'NF-e: 1 hora com problema' }).children
    ).toHaveLength(24);
    expect(screen.getByRole('img', { name: 'CT-e: nenhuma hora com problema' })).toBeVisible();
    expect(screen.getByRole('row', { name: /CT-e/ })).toHaveTextContent('100%');
  });

  it('pinta a hora pelo pior estado dela, sem mudar a disponibilidade', () => {
    render(
      <DocTimelineCard
        end={end}
        documents={[DocumentType.NFe]}
        series={{
          'NFe:SP': [{ ...at(90, 'OPERATIONAL'), worstState: 'DOWN' }, at(30, 'OPERATIONAL')],
        }}
      />
    );
    expect(screen.getByRole('img', { name: 'NF-e: 1 hora com problema' })).toBeVisible();
    expect(screen.getByRole('row', { name: /NF-e/ })).toHaveTextContent('100%');
  });

  it('reserva as linhas enquanto o histórico carrega, com esqueleto no lugar do número', () => {
    render(<DocTimelineCard documents={[DocumentType.NFe]} />);
    const row = screen.getByRole('row', { name: /NF-e/ });
    expect(row).toHaveTextContent('Carregando…');
    expect(row).not.toHaveTextContent('n/d');
  });
});

describe('ProblemsCard ("Serviços com problema")', () => {
  it('conta os serviços com problema ao mesmo tempo nas 72 horas', () => {
    render(
      <ProblemsCard
        end={end}
        series={{
          'NFe:SP': [at(30, 'DOWN')],
          'NFe:MG': [at(40, 'SLOWDOWN')],
          'NFe:BA': [at(40, 'OPERATIONAL')],
        }}
      />
    );
    const chart = screen.getByRole('img', { name: /No máximo 2 serviços com problema/ });
    expect(chart.children).toHaveLength(36);
    expect(screen.getByText(/O pico foi de 2 serviços/)).toBeInTheDocument();
    expect(screen.getByText('agora')).toBeInTheDocument();
    expect(screen.getByText(formatWeekdayHour(end - 72 * 3_600_000))).toBeInTheDocument();
  });

  it('conta a queda que coube entre dois pontos', () => {
    render(
      <ProblemsCard
        end={end}
        series={{ 'NFe:SP': [{ ...at(90, 'OPERATIONAL'), worstState: 'DOWN' }] }}
      />
    );
    expect(screen.getByText(/O pico foi de 1 serviço\./)).toBeInTheDocument();
  });

  it('diz quando não houve problema', () => {
    render(<ProblemsCard end={end} series={{ 'NFe:SP': [at(5, 'OPERATIONAL')] }} />);
    expect(screen.getByText('Nenhum serviço com problema nas últimas 72 horas.')).toBeVisible();
  });
});

describe('formatWeekdayHour', () => {
  it('escreve o dia da semana e a hora de Brasília, sem o ponto', () => {
    expect(formatWeekdayHour(Date.parse('2026-12-12T15:00:00Z'))).toBe('sáb 12h');
  });
});

describe('AttentionNow ("Atenção agora")', () => {
  it('lista os estados com problema, o pior primeiro, com link para a página de cada um', () => {
    render(
      <AttentionNow
        services={[
          svc('NFCe', 'MG', 'SLOWDOWN'),
          svc('NFe', 'BA', 'CONTINGENCY'),
          svc('NFe', 'AM', 'DOWN'),
          svc('NFe', 'SP'),
          svc('NFe', 'RJ', 'ERROR'),
        ]}
      />
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      'AM com NF-e fora do ar.',
      'MG com NFC-e instável.',
      'BA com NF-e em contingência.',
    ]);
    expect(screen.getByRole('link', { name: 'AM' })).toHaveAttribute('href', '/sefaz-am/');
    expect(screen.getByRole('link', { name: 'Ver ocorrências' })).toHaveAttribute(
      'href',
      '/ocorrencias/'
    );
  });

  it('diz que está tudo no ar quando nenhum estado tem problema', () => {
    render(<AttentionNow services={[svc('NFe', 'SP'), svc('NFe', 'RJ', 'ERROR')]} />);
    expect(screen.getByText('Nenhum estado com problema neste momento.')).toBeVisible();
    expect(screen.getByText('1 estado tem documento sem leitura.')).toBeVisible();
  });

  it('sem nenhuma leitura, não diz que está tudo bem', () => {
    const { rerender } = render(<AttentionNow services={[svc('NFe', 'RJ', 'ERROR')]} />);
    expect(screen.getByText('Nenhum estado com leitura agora.')).toBeVisible();
    expect(screen.queryByText(/com problema neste momento/)).toBeNull();
    rerender(<AttentionNow services={[]} />);
    expect(screen.queryByText(/com problema neste momento/)).toBeNull();
  });
});

describe('RecentIncidents', () => {
  const incident = (minutesAgo: number, ufs: string[], endAgo: number | null) => ({
    document: 'NFe',
    authorizer: ufs.length > 1 ? 'SVRS' : ufs[0]!,
    ufs,
    state: 'DOWN' as const,
    start: end - minutesAgo * 60_000,
    end: endAgo === null ? null : end - endAgo * 60_000,
  });

  it('mostra só as três mais recentes e leva à aba Ocorrências', () => {
    render(
      <RecentIncidents
        now={end}
        incidents={[
          incident(10, ['AM'], null),
          incident(120, ['SC', 'PB'], 80),
          incident(300, ['MT'], 260),
          incident(600, ['MG'], 560),
        ]}
      />
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('NF-e fora do ar · SEFAZ-AM');
    expect(items[0]).toHaveTextContent('Ainda em andamento.');
    expect(items[0]).toHaveTextContent('agora · 10 min');
    expect(items[1]).toHaveTextContent('Afetou 2 estados (SC, PB)');
    expect(screen.getByText('Mais 1 nas últimas 72 horas.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver todas' })).toHaveAttribute(
      'href',
      '/ocorrencias/'
    );
  });

  it('sem ninguém ter visto a volta, diz "sem leitura desde" em vez de "voltou"', () => {
    const unread = (minutesAgo: number, endAgo: number) => ({
      ...incident(minutesAgo, ['MT'], endAgo),
      lastReadAt: end - endAgo * 60_000,
    });
    render(<RecentIncidents now={end} incidents={[unread(1600, 1560), unread(2160, 1580)]} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Sem leitura desde 07:00.');
    expect(items[1]).toHaveTextContent('Sem leitura desde 10/11 às 06:40.');
    expect(items[0]).not.toHaveTextContent('Voltou');
  });

  it('diz quando não houve ocorrência', () => {
    render(<RecentIncidents now={end} incidents={[]} />);
    expect(screen.getByText('Nenhuma queda ou instabilidade nas últimas 72 horas.')).toBeVisible();
  });
});

describe('MapDetail', () => {
  it('mostra cada documento do estado em foco', () => {
    render(
      <MapDetail
        uf="BA"
        documents={[DocumentType.NFe, DocumentType.BPe]}
        services={[svc('NFe', 'BA')]}
      />
    );
    expect(screen.getByRole('heading', { name: 'Bahia' })).toBeInTheDocument();
    expect(screen.getByText('sem leitura')).toBeInTheDocument();
    expect(screen.getByText('Tudo no ar')).toBeInTheDocument();
  });

  it('escreve por extenso os documentos com problema', () => {
    render(
      <MapDetail
        uf="MG"
        documents={[DocumentType.NFe, DocumentType.NFCe, DocumentType.CTe]}
        services={[svc('NFe', 'MG'), svc('NFCe', 'MG', 'SLOWDOWN'), svc('CTe', 'MG', 'DOWN')]}
      />
    );
    expect(screen.getByText('2 com problema')).toBeInTheDocument();
    expect(screen.getByText('CT-e fora do ar; NFC-e instável')).toBeInTheDocument();
  });
});
