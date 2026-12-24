import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  emptyIncidentArchive,
  type IncidentArchiveDTO,
  type NfseFileDTO,
} from '@monitor-sefaz/contracts';
import { IncidentPage } from '../src/pages/IncidentPage.js';

const archive: IncidentArchiveDTO = {
  v: 1,
  since: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-15T18:00:00.000Z',
  runs: [
    {
      id: 'CTe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: '2026-12-15T16:05:10.000Z',
      end: '2026-12-15T16:45:10.000Z',
    },
    {
      id: 'NFe:SP',
      authorizer: 'SP',
      state: 'SLOWDOWN',
      start: '2026-12-15T17:30:00.000Z',
      end: null,
    },
    {
      id: 'NFe:AC',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-10T12:00:00.000Z',
      end: '2026-12-10T12:10:00.000Z',
    },
    {
      id: 'NFe:AL',
      authorizer: 'SVRS',
      state: 'SLOWDOWN',
      start: '2026-12-10T12:05:00.000Z',
      end: '2026-12-10T13:00:00.000Z',
    },
  ],
};

const source = vi.hoisted(() => ({ get: vi.fn(), nfse: vi.fn(), status: vi.fn() }));
vi.mock('../src/api/index.js', () => ({
  dataSource: {
    getIncidentArchive: source.get,
    getNfse: source.nfse,
    getStatus: source.status,
  },
}));

/** Abre a página no endereço da ocorrência e, sem `waiting`, espera a leitura terminar. */
async function open(id: string, waiting = false) {
  window.history.replaceState(null, '', `/ocorrencia/${id && `#${id}`}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <IncidentPage />
      </QueryClientProvider>
    );
  });
  if (!waiting) {
    await waitFor(() => expect(screen.queryByText('Carregando a ocorrência…')).toBeNull());
  }
}

const field = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).parentElement!.querySelector('dd')!;

describe('IncidentPage', () => {
  beforeEach(() => {
    source.get.mockReset().mockResolvedValue(archive);
    source.status.mockReset().mockResolvedValue({
      environment: 'production',
      generatedAt: archive.updatedAt,
      services: [],
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mostra serviço, estado, tipo, início, fim, duração, fonte e leitura', async () => {
    await open('CTe-MT-20261215T1605Z');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Registro de ocorrência: CT-e, SEFAZ-MT'
    );
    expect(field('Serviço')).toHaveTextContent('CT-e');
    expect(field('Estado')).toHaveTextContent('Mato Grosso (MT)');
    expect(field('Tipo')).toHaveTextContent('Fora do ar');
    expect(field('Início')).toHaveTextContent('15/12/2026 às 13:05');
    expect(field('Fim')).toHaveTextContent('15/12/2026 às 13:45');
    expect(field('Duração')).toHaveTextContent('40 min');
    expect(field('Fonte')).toHaveTextContent('portal do SVRS');
    expect(field('Última leitura do monitor')).toHaveTextContent('15/12/2026 às 15:00');
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.title).toBe('Ocorrência CT-e SEFAZ-MT 15-12-2026 | Monitor SEFAZ');
  });

  it('acha a queda que só o status ao vivo tem, como a lista que leva até aqui', async () => {
    source.status.mockResolvedValue({
      environment: 'production',
      generatedAt: '2026-12-15T18:05:00.000Z',
      services: [{ id: 'NFe:MT', uf: 'MT', document: 'NFe', authorizer: 'MT', state: 'DOWN' }],
    });
    await open('NFe-MT-20261215T1805Z');
    expect(field('Serviço')).toHaveTextContent('NF-e');
    expect(field('Fim')).toHaveTextContent('Em andamento');
  });

  it('traz a ressalva sem prometer validade e o endereço para o papel', async () => {
    await open('CTe-MT-20261215T1605Z');
    const note = screen.getByRole('region', { name: 'Isto não é um documento oficial' });
    expect(note).toHaveTextContent('monitor independente');
    expect(note).toHaveTextContent('horários são de Brasília');
    expect(note).toHaveTextContent('de 5 em 5 minutos');
    expect(note).toHaveTextContent('90 dias');
    expect(note).toHaveTextContent(
      `Endereço deste registro: ${window.location.origin}/ocorrencia/#CTe-MT-20261215T1605Z`
    );
  });

  it('diz que a ocorrência em andamento não tinha voltado na última leitura', async () => {
    await open('NFe-SP-20261215T1730Z');
    expect(field('Tipo')).toHaveTextContent('Instável');
    expect(field('Fim')).toHaveTextContent(
      'Em andamento: não tinha voltado na leitura de 15/12/2026 às 15:00'
    );
    expect(field('Duração')).toHaveTextContent('30 min até essa leitura');
  });

  it('sem leitura no meio da queda, não dá a última leitura como a volta', async () => {
    const [mt] = archive.runs;
    source.get.mockResolvedValue({ ...archive, runs: [{ ...mt!, lastReadAt: mt!.end! }] });
    await open('CTe-MT-20261215T1605Z');
    expect(field('Fim')).toHaveTextContent('Sem leitura desde 15/12/2026 às 13:45');
    expect(field('Duração')).toHaveTextContent('40 min até essa leitura');
    expect(screen.getByText(/não registrou a volta/)).toBeInTheDocument();
  });

  it('na tabela, só o estado que ficou sem leitura diz "sem leitura desde"', async () => {
    const [, , ac, al] = archive.runs;
    source.get.mockResolvedValue({
      ...archive,
      runs: [{ ...ac!, lastReadAt: ac!.end! }, al!],
    });
    await open('NFe-SVRS-20261210T1200Z');
    expect(field('Fim')).toHaveTextContent(/^10\/12\/2026 às 10:00$/);
    const [, acRow, alRow] = within(screen.getByRole('table')).getAllByRole('row');
    expect(acRow).toHaveTextContent('Sem leitura desde 10/12/2026 às 09:10');
    expect(alRow).not.toHaveTextContent('Sem leitura');
  });

  it('com mais de um estado, traz o horário de cada um', async () => {
    await open('NFe-SVRS-20261210T1200Z');
    expect(field('Estados')).toHaveTextContent('Acre (AC) e Alagoas (AL)');
    const [, ac, al] = within(screen.getByRole('table')).getAllByRole('row');
    expect(ac).toHaveTextContent(/AC.*Fora do ar.*09:00.*09:10.*10 min/);
    expect(al).toHaveTextContent(/AL.*Instável.*09:05.*10:00.*55 min/);
  });

  it('imprime e copia o link com a ocorrência', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await open('CTe-MT-20261215T1605Z');
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir ou salvar em PDF' }));
    expect(print).toHaveBeenCalledOnce();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    });
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/ocorrencia/#CTe-MT-20261215T1605Z`
    );
  });

  it('avisa quando o identificador não existe mais e quando não veio nenhum', async () => {
    await open('CTe-MT-20260101T0000Z');
    expect(
      screen.getByRole('heading', { name: 'Esta ocorrência não está no registro' })
    ).toBeInTheDocument();
    expect(screen.getByText(/saiu dos 90 dias.*ou o link está errado/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Imprimir/ })).toBeNull();

    await act(async () => {
      window.history.replaceState(null, '', '/ocorrencia/');
      window.dispatchEvent(new Event('hashchange'));
    });
    expect(
      screen.getByRole('heading', { name: 'Nenhuma ocorrência escolhida' })
    ).toBeInTheDocument();
  });

  it('troca de ocorrência quando o # muda com a página aberta', async () => {
    await open('CTe-MT-20261215T1605Z');
    await act(async () => {
      window.history.replaceState(null, '', '/ocorrencia/#NFe-SP-20261215T1730Z');
      window.dispatchEvent(new Event('hashchange'));
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('NF-e, SEFAZ-SP');
  });

  it('enquanto lê, espera; na falha, oferece tentar de novo e então mostra', async () => {
    let fail: (e: Error) => void = () => {};
    source.get.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await open('CTe-MT-20261215T1605Z', true);
    expect(screen.getByText('Carregando a ocorrência…')).toBeInTheDocument();
    await act(async () => fail(new Error('503')));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar as ocorrências'
    );
    expect(screen.queryByText(/ou o link está errado/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    });
    expect(await screen.findByText('Dados da ocorrência')).toBeInTheDocument();
  });

  it('sem o arquivo (404), não diz que a ocorrência saiu do registro', async () => {
    source.get.mockResolvedValue(emptyIncidentArchive());
    await open('CTe-MT-20261215T1605Z');
    expect(
      await screen.findByRole('heading', { name: 'As ocorrências não estão disponíveis' })
    ).toBeInTheDocument();
  });
});

describe('IncidentPage com uma queda da NFS-e Nacional', () => {
  const nfse: NfseFileDTO = {
    v: 1,
    measuredAt: '2026-12-15T18:00:00.000Z',
    start: '2026-12-14T18:00:00.000Z',
    stepMinutes: 15,
    services: [
      {
        id: 'sefin',
        name: 'Sefin Nacional',
        role: 'Recebe a DPS e emite a NFS-e.',
        url: 'https://sefin.nfse.gov.br/',
        environment: 'producao',
        status: 'online',
        httpStatus: 200,
        responseMs: 200,
        handshakeMs: 100,
        since: null,
        uptime24h: 1,
        uptime7d: 1,
        strip: '',
        latency: [],
      },
    ],
    incidents: [
      {
        id: 'adn',
        name: 'ADN (Ambiente de Dados Nacional)',
        start: '2026-12-15T17:30:20.000Z',
        end: null,
      },
      {
        id: 'sefin',
        name: 'Sefin Nacional',
        start: '2026-12-15T16:05:10.000Z',
        end: '2026-12-15T16:45:10.000Z',
        detail: 'HTTP 503',
      },
      {
        id: 'sefin',
        name: 'Sefin Nacional',
        start: '2026-12-08T18:04:00.000Z',
        end: '2026-12-08T19:00:00.000Z',
      },
    ],
  };

  beforeEach(() => {
    source.get.mockReset().mockResolvedValue(archive);
    source.nfse.mockReset().mockResolvedValue(nfse);
  });

  it('mostra serviço, motivo, início, fim, duração e fonte, sem ler o arquivo da SEFAZ', async () => {
    await open('NFSe-sefin-20261215T1605Z');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Registro de ocorrência: NFS-e, Sefin Nacional'
    );
    expect(field('Serviço')).toHaveTextContent('NFS-e Nacional, Sefin Nacional');
    expect(field('Serviço')).toHaveTextContent('Recebe a DPS e emite a NFS-e.');
    expect(field('Motivo')).toHaveTextContent('HTTP 503');
    expect(field('Início')).toHaveTextContent('15/12/2026 às 13:05');
    expect(field('Fim')).toHaveTextContent('15/12/2026 às 13:45');
    expect(field('Duração')).toHaveTextContent('40 min');
    expect(field('Fonte')).toHaveTextContent('Não é um aviso do governo');
    expect(document.title).toBe('Ocorrência NFS-e Sefin Nacional 15-12-2026 | Monitor SEFAZ');
    expect(source.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/pode ter começado antes/)).toBeNull();
  });

  it('avisa que guarda 7 dias e manda salvar em PDF, e imprime', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await open('NFSe-sefin-20261215T1605Z');
    const note = screen.getByRole('region', { name: 'Isto não é um documento oficial' });
    expect(note).toHaveTextContent('guarda 7 dias destas quedas, e não 90');
    expect(note).toHaveTextContent('salve em PDF');
    expect(note).toHaveTextContent(
      `Endereço deste registro: ${window.location.origin}/ocorrencia/#NFSe-sefin-20261215T1605Z`
    );
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir ou salvar em PDF' }));
    expect(print).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('em andamento, conta até a última medição e não inventa motivo', async () => {
    await open('NFSe-adn-20261215T1730Z');
    expect(field('Fim')).toHaveTextContent('não tinha voltado na medição de 15/12/2026 às 15:00');
    expect(field('Duração')).toHaveTextContent('30 min até essa medição');
    expect(screen.queryByText('Motivo')).toBeNull();
  });

  it('no começo dos 7 dias, diz que a queda pode ter começado antes', async () => {
    await open('NFSe-sefin-20261208T1804Z');
    expect(screen.getByText(/Ela pode ter começado antes do início/)).toBeInTheDocument();
  });

  it('fora dos 7 dias, diz o prazo e leva à lista da NFS-e', async () => {
    await open('NFSe-sefin-20261101T0000Z');
    expect(
      screen.getByRole('heading', { name: 'Esta queda não está mais no registro' })
    ).toBeInTheDocument();
    expect(screen.getByText(/guarda 7 dias .* e não 90/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver as quedas da NFS-e/ })).toHaveAttribute(
      'href',
      '/nfse-nacional/#nfse-quedas'
    );
  });

  it('sem o arquivo, não diz que a queda saiu do registro', async () => {
    source.nfse.mockResolvedValue(null);
    await open('NFSe-sefin-20261215T1605Z');
    expect(
      screen.getByRole('heading', { name: 'As quedas da NFS-e Nacional não estão disponíveis' })
    ).toBeInTheDocument();
  });

  it('na falha da leitura, oferece tentar de novo', async () => {
    source.nfse.mockRejectedValueOnce(new Error('503'));
    await open('NFSe-sefin-20261215T1605Z');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar as quedas da NFS-e Nacional'
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    });
    expect(await screen.findByText('Dados da ocorrência')).toBeInTheDocument();
  });

  it('troca entre uma queda da SEFAZ e uma da NFS-e com a página aberta', async () => {
    await open('CTe-MT-20261215T1605Z');
    await act(async () => {
      window.history.replaceState(null, '', '/ocorrencia/#NFSe-sefin-20261215T1605Z');
      window.dispatchEvent(new Event('hashchange'));
    });
    expect(await screen.findByText('NFS-e Nacional, Sefin Nacional')).toBeInTheDocument();
  });
});
