import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CLASS_TRIB_PAGE_URL, type ClassTribFileDTO } from '@monitor-sefaz/contracts';
import { ClassTribCard } from '../src/components/ClassTribCard.js';

const FILE: ClassTribFileDTO = {
  v: 1,
  since: '2026-12-01T11:00:00.000Z',
  readAt: '2026-12-23T11:05:00.000Z',
  attemptedAt: '2026-12-23T11:05:00.000Z',
  failures: 0,
  columns: { cst: [], classTrib: ['IndNfe'] },
  rows: [{ code: '000001', name: 'Situações tributadas', indicators: ['IndNfe'] }],
  changes: [],
};

const CHANGE: ClassTribFileDTO['changes'][number] = {
  readAt: '2026-12-23T11:05:00.000Z',
  added: [{ code: '200099', name: 'Código novo' }],
  removed: [],
  changed: [
    { code: '200', name: 'Alíquota reduzida', what: ['indicador ligado: diferimento'] },
    { code: '200030', name: 'Dispositivos', what: ['redução do IBS: 100% (antes, 60%)'] },
  ],
  documents: ['NFe'],
};

function open(file: ClassTribFileDTO | null, status = 200): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(file), { status: file ? status : 404 }))
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ClassTribCard />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ClassTribCard', () => {
  it('mostra o que entrou e mudou, quando foi lida e o link da tabela oficial', async () => {
    open({ ...FILE, changes: [CHANGE] });
    expect(await screen.findByText('23/12/2026: 1 entrou, 2 mudaram')).toBeInTheDocument();
    expect(screen.getByText('200099')).toBeInTheDocument();
    expect(screen.getByText('CST 200')).toBeInTheDocument();
    expect(screen.getByText('redução do IBS: 100% (antes, 60%)')).toBeInTheDocument();
    expect(screen.getByText(/Última leitura: 23\/12\/2026 às 08:05/)).toHaveTextContent(
      'Vale a tabela oficial.'
    );
    expect(screen.getByRole('link', { name: 'Ver a tabela oficial' })).toHaveAttribute(
      'href',
      CLASS_TRIB_PAGE_URL
    );
  });

  it('sem mudança, diz desde quando', async () => {
    open(FILE);
    expect(
      await screen.findByText('Nenhuma mudança desde a primeira leitura, em 01/12/2026.')
    ).toBeInTheDocument();
  });

  it('uma leitura com muitos códigos abre o resto num botão', async () => {
    const added = Array.from({ length: 20 }, (_, i) => ({ code: `2001${10 + i}`, name: 'Novo' }));
    open({ ...FILE, changes: [{ ...CHANGE, added, changed: [] }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar os outros 12' }));
    expect(screen.getByText('200129')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sem o arquivo (404), não aparece; com falha na leitura, avisa', async () => {
    open(null);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('heading')).toBeNull();
    cleanup();
    open(FILE, 503);
    expect(
      await screen.findByText(/Não foi possível carregar as mudanças da tabela/)
    ).toBeInTheDocument();
  });
});
