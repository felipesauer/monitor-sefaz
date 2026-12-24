import { DocumentType } from '@monitor-sefaz/catalog';
import type { MaintenanceFileDTO, PlannedOutageDTO } from '@monitor-sefaz/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MaintenanceBanners, MaintenanceNoticeView } from '../src/components/MaintenanceNotice.js';
import { documentsBy } from '../src/lib/ufFacts.js';
import { outageWhen } from '../src/lib/maintenance.js';

const at = (iso: string) => Date.parse(iso);
/** Quarta-feira, 23/12/2026, 12h em Brasília. */
const WEDNESDAY = at('2026-12-23T15:00:00Z');
/** Domingo, 27/12/2026, 8h em Brasília. */
const SUNDAY = at('2026-12-27T11:00:00Z');

const outage: PlannedOutageDTO = {
  id: '2944-20261226',
  title: 'Manutenção Data Center SVRS',
  link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/2944',
  agency: 'SVRS',
  documents: [DocumentType.NFe, DocumentType.NFCe],
  publishedAt: '2026-12-23',
  text: '',
  date: '2026-12-26',
  start: '2026-12-26T03:00:00.000Z',
  end: '2026-12-26T08:00:00.000Z',
};

const file = (
  status: 'clear' | 'notice',
  text: string,
  readAt: string,
  rest: Partial<MaintenanceFileDTO> = {}
): MaintenanceFileDTO => ({
  updatedAt: readAt,
  window: { status, text, sunday: '2026-12-27', readAt },
  outages: [],
  notices: [],
  ...rest,
});
const NONE = 'Não há manutenção prevista para o próximo Domingo';

const line = () => screen.getByTestId('janela-svrs');

describe('MaintenanceNotice: a janela de domingo', () => {
  it('sem leitura do portal, mostra a janela de sempre e o atalho para a contingência', () => {
    render(<MaintenanceNoticeView file={null} now={WEDNESDAY} />);
    expect(line()).toHaveTextContent('Manutenção programada do SVRS: domingos, das 7h às 9h');
    expect(line()).toHaveTextContent('Próxima: dom., 27/12');
    expect(screen.getByRole('link', { name: 'Ver contingência' })).toHaveAttribute(
      'href',
      '/contingencia/'
    );
  });

  it('dentro da janela, avisa e leva à contingência', () => {
    render(<MaintenanceNoticeView file={null} now={SUNDAY} />);
    expect(screen.getByRole('status')).toHaveTextContent('em manutenção programada agora');
    expect(screen.getByRole('link', { name: 'Ver contingência' })).toBeInTheDocument();
  });

  it('quando o portal diz há pouco que não há manutenção, não anuncia uma', () => {
    render(
      <MaintenanceNoticeView file={file('clear', NONE, '2026-12-23T14:15:00Z')} now={WEDNESDAY} />
    );
    expect(line()).toHaveTextContent(
      'Sem manutenção do SVRS prevista para dom., 27/12, segundo o portal dele (lido às 11:15).'
    );
  });

  it('dentro da janela desmentida, não avisa manutenção', () => {
    render(
      <MaintenanceNoticeView file={file('clear', NONE, '2026-12-27T10:15:00Z')} now={SUNDAY} />
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(line()).toHaveTextContent('Sem manutenção do SVRS prevista');
  });

  it('com a leitura velha, volta ao aviso de sempre', () => {
    render(
      <MaintenanceNoticeView file={file('clear', NONE, '2026-12-27T07:00:00Z')} now={SUNDAY} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('em manutenção programada agora');
  });

  it('um texto que não conhece aparece como veio, escapado, e o aviso continua', () => {
    const text = 'Haverá manutenção <img src=x>';
    const { container } = render(
      <MaintenanceNoticeView file={file('notice', text, '2026-12-27T10:15:00Z')} now={SUNDAY} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('em manutenção programada agora');
    expect(screen.getByRole('status')).toHaveTextContent(`“${text}” (lido às 07:15)`);
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('MaintenanceNotice: paradas anunciadas', () => {
  const withOutage = file('clear', NONE, '2026-12-23T14:15:00Z', { outages: [outage] });

  it('mostra quando é, para quais documentos e o link do aviso', () => {
    render(<MaintenanceNoticeView file={withOutage} now={WEDNESDAY} />);
    expect(screen.getByText(/Parada anunciada pelo SVRS/).parentElement).toHaveTextContent(
      'Parada anunciada pelo SVRS para NF-e e NFC-e: sábado, 26/12/2026, das 0h às 5h.'
    );
    expect(screen.getByRole('link', { name: outage.title })).toHaveAttribute('href', outage.link);
    // O domingo é outro dia, e o portal continua dizendo que não há nada nele.
    expect(line()).toHaveTextContent('Sem manutenção do SVRS prevista');
  });

  it('no horário anunciado, diz que é agora; depois, some', () => {
    const { rerender } = render(
      <MaintenanceNoticeView file={withOutage} now={at('2026-12-26T04:00:00Z')} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Agora é o horário de uma parada');
    rerender(<MaintenanceNoticeView file={withOutage} now={at('2026-12-26T08:00:00Z')} />);
    expect(screen.queryByText(/parada anunciada/i)).toBeNull();
  });

  it('no painel de um documento, só as paradas dele', () => {
    render(<MaintenanceNoticeView file={withOutage} now={WEDNESDAY} document="CTe" />);
    expect(screen.queryByText(/Parada anunciada/)).toBeNull();
  });

  it('o aviso sem data mostra só o título, sem dizer quando é', () => {
    const { id, text, date, start, end, ...notice } = outage;
    void [id, text, date, start, end];
    const undated = file('clear', NONE, '2026-12-23T14:15:00Z', {
      notices: [{ ...notice, title: 'Bloqueio provisório', link: 'javascript:alert(1)' }],
    });
    render(<MaintenanceNoticeView file={undated} now={WEDNESDAY} />);
    expect(screen.getByText(/Bloqueio provisório/)).toHaveTextContent(
      'Aviso do portal do SVRS que fala de manutenção ou parada, de 23/12/2026: Bloqueio provisório'
    );
    expect(screen.queryByRole('link', { name: 'Bloqueio provisório' })).toBeNull();
  });
});

describe('outageWhen', () => {
  it('diz só o que o aviso diz', () => {
    expect(outageWhen({ ...outage, end: null })).toBe('sábado, 26/12/2026, a partir das 0h');
    expect(outageWhen({ ...outage, start: null, end: null })).toBe(
      'sábado, 26/12/2026, sem horário claro no aviso'
    );
    expect(
      outageWhen({ ...outage, start: '2026-12-27T01:30:00Z', end: '2026-12-27T05:00:00Z' })
    ).toBe('sábado, 26/12/2026, das 22h30 às 2h de 27/12');
  });
});

describe('MaintenanceBanners: o aviso nas outras páginas', () => {
  afterEach(() => vi.useRealTimers());

  const banners = (documents: readonly string[], now: number, data: MaintenanceFileDTO | null) => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(['maintenance'], data);
    return render(
      <QueryClientProvider client={client}>
        <MaintenanceBanners documents={documents} />
      </QueryClientProvider>
    );
  };
  const announced = file('clear', NONE, '2026-12-23T14:15:00Z', { outages: [outage] });

  it('mostra a parada que atinge os documentos da página, e só ela', () => {
    banners(['NFe'], WEDNESDAY, announced);
    expect(screen.getByText('Parada anunciada pelo SVRS')).toBeInTheDocument();
  });

  it('some quando a parada é de outros documentos ou o SVRS não atende o estado', () => {
    expect(banners(['BPe'], WEDNESDAY, announced).container).toBeEmptyDOMElement();
    // SP autoriza a NF-e e a NFC-e em casa: uma parada do SVRS nelas não o atinge.
    expect(documentsBy('SVRS', 'SP')).not.toContain('NFe');
    expect(documentsBy('SVRS', 'AC')).toContain('NFe');
    expect(
      banners(documentsBy('SVRS', 'SP'), WEDNESDAY, announced).container
    ).toBeEmptyDOMElement();
  });

  it('avisa a manutenção de domingo só enquanto ela acontece', () => {
    expect(banners(['BPe'], WEDNESDAY, null).container).toBeEmptyDOMElement();
    banners(['BPe'], SUNDAY, null);
    expect(screen.getByRole('status')).toHaveTextContent('em manutenção programada agora');
  });
});
