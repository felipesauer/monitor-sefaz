import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { emptyIncidentArchive, type IncidentArchiveDTO } from '@monitor-sefaz/contracts';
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

const source = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../src/api/index.js', () => ({ dataSource: { getIncidentArchive: source.get } }));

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
  beforeEach(() => source.get.mockReset().mockResolvedValue(archive));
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
