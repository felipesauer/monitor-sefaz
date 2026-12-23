import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { NfseMunicipalitiesFileDTO } from '@monitor-sefaz/contracts';
import { loadSchemas } from '../src/api/loadSchemas.js';
import { NfseMunicipalitySearch } from '../src/components/NfseMunicipalitySearch.js';

const file = (checkedAt = new Date().toISOString()): NfseMunicipalitiesFileDTO => ({
  v: 1,
  listDate: '2026-11-24',
  checkedAt,
  sourceUrl: 'https://www.gov.br/nfse/lista.xlsx',
  ufs: {
    AM: [['Fonte Boa', 'inactive', '2026-11-02']],
    PI: [['Bom Jesus', 'issuer', '2026-01-01']],
    RN: [['Bom Jesus', 'active', '2025-12-19']],
    SP: Array.from({ length: 12 }, (_, i) => [
      `Santa ${String.fromCharCode(65 + i)}`,
      'active',
      null,
    ]),
  },
});

function stub(respond: () => Promise<Response>) {
  const fetcher = vi.fn(respond);
  vi.stubGlobal('fetch', fetcher);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <NfseMunicipalitySearch />
    </QueryClientProvider>
  );
  return fetcher;
}
const input = () => screen.getByRole('searchbox', { name: 'Município' });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const status = () => screen.getByRole('status');

// O Zod entra sob demanda, e a primeira carga pode passar do prazo das esperas abaixo.
beforeAll(async () => void (await loadSchemas()));
afterEach(() => {
  vi.unstubAllGlobals();
  // A busca fica no endereço: sem isto, um teste começaria com a do anterior.
  window.history.replaceState(null, '', '/');
});

describe('NfseMunicipalitySearch', () => {
  it('abre pelo link com o município e o estado já procurados', async () => {
    window.history.replaceState(null, '', '/nfse-nacional/?municipio=bom+jesus&uf=pi');
    stub(async () => Response.json(file()));
    expect(input()).toHaveValue('bom jesus');
    expect(await screen.findByRole('heading', { name: /Bom Jesus/ })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(window.location.search).toBe('?municipio=bom+jesus&uf=pi');
  });

  it('só baixa a lista quando a pessoa entra na busca', async () => {
    const fetcher = stub(async () => Response.json(file()));
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Ver a lista em gov.br/nfse' })).toHaveAttribute(
      'href',
      'https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes'
    );
    fireEvent.focus(input());
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(String(fetcher.mock.calls[0]?.at(0))).toContain('data/nfse-municipalities.json');
    expect(await screen.findByText(/conveniados de 24\/11\/2026, conferida/)).toBeInTheDocument();
    type('bom');
    await screen.findAllByRole('listitem');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('separa os homônimos por estado e responde adesão, operação e emissor', async () => {
    stub(async () => Response.json(file()));
    type('BOM JESUS');
    await waitFor(() => expect(status()).toHaveTextContent('2 municípios encontrados.'));
    const [pi, rn] = screen
      .getAllByRole('listitem')
      .filter((li) => within(li).queryByRole('heading'));
    expect(pi).toHaveTextContent('Bom Jesus Piauí (PI)');
    expect(pi).toHaveTextContent('Aderiu ao convênioSim');
    expect(pi).toHaveTextContent('Em operaçãoSim, desde 01/01/2026');
    expect(pi).toHaveTextContent('Emissor nacionalHabilitado pelo município');
    expect(rn).toHaveTextContent('Em operaçãoSim, desde 19/12/2025');
    expect(rn).toHaveTextContent('Emissor nacionalNão habilitado pelo município');

    fireEvent.click(screen.getByRole('combobox', { name: 'Estado' }));
    fireEvent.click(screen.getByRole('option', { name: 'Piauí (PI)' }));
    expect(status()).toHaveTextContent('1 município encontrado.');
  });

  it('quem só aderiu aparece como ainda não em operação', async () => {
    stub(async () => Response.json(file()));
    type('fonte boa');
    const item = (await screen.findByRole('heading', { name: /Fonte Boa/ })).closest('li')!;
    expect(item).toHaveTextContent('Aderiu ao convênioSim');
    expect(item).toHaveTextContent('Em operaçãoAinda não');
    expect(item).toHaveTextContent('a lista oficial o traz como não ativo');
    expect(item).not.toHaveTextContent('desde');
  });

  it('mostra os primeiros e pede mais do nome quando são muitos', async () => {
    stub(async () => Response.json(file()));
    type('santa');
    await waitFor(() => expect(status()).toHaveTextContent('12 municípios encontrados.'));
    expect(status()).toHaveTextContent('Aqui estão os 8 primeiros');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(8);
  });

  it('sem resultado, diz o que fazer', async () => {
    stub(async () => Response.json(file()));
    type('Atlântida');
    await waitFor(() => expect(status()).toHaveTextContent('Nenhum município com esse nome'));
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    type('');
    expect(status()).toBeEmptyDOMElement();
  });

  it('avisa que está carregando', async () => {
    stub(() => new Promise(() => {}));
    type('bom jesus');
    expect(await screen.findByText('Carregando a lista de municípios…')).toBeInTheDocument();
  });

  it('com falha ao ler, avisa e deixa tentar de novo', async () => {
    let fail = true;
    stub(async () => (fail ? new Response('', { status: 503 }) : Response.json(file())));
    type('bom jesus');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar a lista de municípios.');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(status()).toHaveTextContent('2 municípios encontrados.'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('antes da primeira leitura da coleta, manda para a lista oficial', async () => {
    stub(async () => new Response('', { status: 404 }));
    type('bom jesus');
    expect(await screen.findByText(/ainda não leu a lista de municípios/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('avisa quando a lista não é conferida há mais de três semanas', async () => {
    stub(async () => Response.json(file('2026-01-10T12:00:00.000Z')));
    fireEvent.focus(input());
    expect(
      await screen.findByText(/não consegue conferir a lista desde 10\/01\/2026/)
    ).toBeInTheDocument();
  });
});
