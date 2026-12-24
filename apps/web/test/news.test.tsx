import { DocumentType } from '@monitor-sefaz/catalog';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import { NewsList } from '../src/components/NewsList.js';
import {
  featuredIndex,
  filterNews,
  formatNewsDate,
  newsDateLabel,
  newsDay,
  safeNewsLink,
} from '../src/lib/news.js';
import { opensInViewer, pdfCopyUrl, pdfViewUrl } from '../src/lib/pdf.js';

const item = (title: string, overrides: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: null,
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: '2026-12-10',
  firstSeenAt: '2026-12-11T15:00:00.000Z',
  ...overrides,
});

describe('filterNews', () => {
  const items = [
    item('NT NF-e'),
    item('Ajuste', { category: 'legislation', documents: [] }),
    item('NT CT-e', { documents: [DocumentType.CTe] }),
  ];

  it('filtra por categoria e por documento', () => {
    expect(filterNews(items, { category: 'ALL', document: 'ALL' })).toHaveLength(3);
    expect(filterNews(items, { category: 'legislation', document: 'ALL' })).toEqual([items[1]]);
    expect(filterNews(items, { category: 'ALL', document: 'CTe' })).toEqual([items[2]]);
  });
});

describe('safeNewsLink', () => {
  it('só aceita http e https', () => {
    expect(safeNewsLink('https://www.gov.br/x')).toBe('https://www.gov.br/x');
    expect(safeNewsLink('javascript:alert(1)')).toBeNull();
    expect(safeNewsLink('sem-esquema')).toBeNull();
    expect(safeNewsLink(null)).toBeNull();
  });
});

describe('datas do feed', () => {
  it('mostra a data de publicação, ou quando o monitor viu o item no horário de Brasília', () => {
    expect(formatNewsDate('2026-12-10')).toBe('10/12/2026');
    expect(
      newsDateLabel({ title: 'Informe', link: null, publishedAt: '2026-12-10', firstSeenAt: '' })
    ).toBe('10/12/2026');
    expect(
      newsDateLabel({
        title: 'Informe',
        link: null,
        publishedAt: null,
        firstSeenAt: '2026-12-12T01:00:00.000Z',
      })
    ).toBe('visto em 11/12/2026');
  });

  it('um ato antigo sem data mostra o ano dele, não o dia em que o monitor o viu', () => {
    const seen = '2026-12-12T01:00:00.000Z';
    expect(
      newsDateLabel({
        title: 'Ajuste SINIEF 01/20',
        link: null,
        publishedAt: null,
        firstSeenAt: seen,
      })
    ).toBe('publicado em 2020');
    expect(
      newsDay({ title: 'Ajuste SINIEF 01/20', link: null, publishedAt: null, firstSeenAt: seen })
    ).toEqual({ day: '2020', month: 'ano' });
    expect(
      newsDay({ title: 'Nota Técnica 2019.001', link: null, publishedAt: null, firstSeenAt: seen })
    ).toEqual({ day: '2019', month: 'ano' });
  });

  it('o destaque é o primeiro item com data de publicação', () => {
    expect(featuredIndex([{ publishedAt: null }, { publishedAt: '2026-12-01' }])).toBe(1);
    expect(featuredIndex([{ publishedAt: null }, { publishedAt: null }])).toBe(0);
  });
});

describe('newsDay', () => {
  it('dá o dia e o mês abreviado, da publicação ou de quando foi visto', () => {
    expect(newsDay({ title: 'x', link: null, publishedAt: '2026-12-05', firstSeenAt: '' })).toEqual(
      {
        day: '05',
        month: 'dez',
      }
    );
    expect(
      newsDay({
        title: 'x',
        link: null,
        publishedAt: null,
        firstSeenAt: '2026-01-12T01:00:00.000Z',
      })
    ).toEqual({
      day: '11',
      month: 'jan',
    });
  });
});

describe('NewsList', () => {
  const at = (url: string) => window.history.replaceState(null, '', url);
  const MIXED = [
    item('Nota da NF-e'),
    item('Ajuste SINIEF', { category: 'legislation', documents: [DocumentType.CTe] }),
    item('Nota do CT-e', { documents: [DocumentType.CTe] }),
  ];
  const chip = (name: string) => screen.getByRole('button', { name });

  afterEach(() => at('/'));

  it('abre com o tipo e o documento do endereço', () => {
    at('/noticias/?tipo=technical-note&documento=CTe');
    render(<NewsList items={MIXED} />);
    expect(chip('Notas Técnicas')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('CT-e')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Nota do CT-e')).toBeInTheDocument();
    expect(screen.queryByText('Nota da NF-e')).toBeNull();
    expect(screen.queryByText('Ajuste SINIEF')).toBeNull();
  });

  it('guarda a escolha no endereço, e "Tudo" tira o parâmetro', () => {
    at('/noticias/');
    render(<NewsList items={MIXED} />);
    fireEvent.click(chip('CT-e'));
    expect(window.location.search).toBe('?documento=CTe');
    fireEvent.click(chip('Legislação'));
    expect(window.location.search).toBe('?documento=CTe&tipo=legislation');
    fireEvent.click(chip('Todos os documentos'));
    fireEvent.click(chip('Tudo'));
    expect(window.location.search).toBe('');
  });

  it('um valor que não está nos filtros vale como todos', () => {
    at('/noticias/?tipo=xyz&documento=NF3e');
    render(<NewsList items={MIXED} />);
    expect(chip('Tudo')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Todos os documentos')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Nota da NF-e')).toBeInTheDocument();
  });

  it('na página de um documento só, o documento do endereço não esconde nada', () => {
    at('/bpe/?documento=CTe');
    render(<NewsList items={MIXED} singleDocument />);
    expect(screen.getByText('Nota da NF-e')).toBeInTheDocument();
  });

  it('mostra título, fonte e link externo seguro', () => {
    render(
      <NewsList
        items={[
          item('Com link', { link: 'https://www.nfe.fazenda.gov.br/nt' }),
          item('Link perigoso', { link: 'javascript:alert(1)' }),
        ]}
      />
    );
    const anchor = screen.getByText('Com link').closest('a');
    expect(anchor).toHaveAttribute('href', 'https://www.nfe.fazenda.gov.br/nt');
    expect(anchor).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('Link perigoso').closest('a')).toBeNull();
    expect(screen.getAllByText('Portal da NF-e')).toHaveLength(2);
  });

  it('filtra pelos chips de tipo e de documento', () => {
    render(
      <NewsList
        items={[
          item('Nota da NF-e'),
          item('Ajuste SINIEF', { category: 'legislation', documents: [] }),
          item('Nota do CT-e', { documents: [DocumentType.CTe] }),
        ]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Legislação' }));
    expect(screen.getByText('Ajuste SINIEF')).toBeInTheDocument();
    expect(screen.queryByText('Nota da NF-e')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tudo' }));
    fireEvent.click(screen.getByRole('button', { name: 'CT-e' }));
    expect(screen.getByText('Nota do CT-e')).toBeInTheDocument();
    expect(screen.queryByText('Ajuste SINIEF')).not.toBeInTheDocument();
  });

  it('põe a primeira publicação do filtro em destaque e as outras com o quadro de data', () => {
    render(
      <NewsList
        items={[
          item('Primeira', { publishedAt: '2026-12-12' }),
          item('Segunda', { publishedAt: '2026-11-03' }),
        ]}
      />
    );
    expect(screen.getByText('Em destaque')).toBeInTheDocument();
    expect(screen.getByText('03')).toBeInTheDocument();
    expect(screen.getByText('nov')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('pagina com "Mostrar mais"', () => {
    const items = Array.from({ length: 5 }, (_, i) => item(`Item ${i}`));
    render(<NewsList items={items} pageSize={2} />);
    expect(screen.queryByText('Item 2')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais (3)' }));
    expect(screen.getByText('Item 3')).toBeInTheDocument();
  });
});

describe('FeedCard ("Receba as ocorrências")', () => {
  afterEach(() => Reflect.deleteProperty(navigator, 'clipboard'));

  it('aponta o RSS geral das ocorrências e oferece copiar o endereço', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {} });
    const { FeedCard } = await import('../src/pages/NewsPage.js');
    render(<FeedCard />);
    const card = screen.getByRole('region', { name: 'Receba as ocorrências' });
    expect(within(card).getByRole('link', { name: 'Assinar o RSS' })).toHaveAttribute(
      'href',
      '/feed.xml'
    );
    expect(within(card).getByRole('button', { name: 'Copiar endereço do RSS' })).toBeVisible();
  });
});

const NT = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=a%3D';

describe('pdfViewUrl', () => {
  it('passa pelo Worker só os arquivos dos portais, e só com o Worker configurado', () => {
    expect(pdfViewUrl(NT, 'https://w.example/')).toBe(
      `https://w.example/pdf?url=${encodeURIComponent(NT)}`
    );
    expect(pdfViewUrl('https://www.gov.br/receita/noticia', 'https://w.example')).toBeNull();
    expect(pdfViewUrl(NT, '')).toBeNull();
    expect(pdfViewUrl(null, 'https://w.example')).toBeNull();
  });

  it('a cópia guardada pela coleta fica em data/pdf do site, e só com nome válido', () => {
    expect(pdfCopyUrl('ab12.pdf', '/monitor-sefaz/')).toBe('/monitor-sefaz/data/pdf/ab12.pdf');
    expect(pdfCopyUrl('ab12.pdf', '/x')).toBe('/x/data/pdf/ab12.pdf');
    expect(pdfCopyUrl('../segredo.pdf', '/')).toBeNull();
    expect(pdfCopyUrl(undefined, '/')).toBeNull();
  });

  it('Ctrl, Cmd, Shift e o botão do meio seguem para a nova aba', () => {
    const click = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
    expect(opensInViewer(click)).toBe(true);
    expect(opensInViewer({ ...click, ctrlKey: true })).toBe(false);
    expect(opensInViewer({ ...click, metaKey: true })).toBe(false);
    expect(opensInViewer({ ...click, button: 1 })).toBe(false);
  });
});

describe('visualizador de PDF nas notícias', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('o clique abre o PDF na página, com Baixar (do portal) e Abrir em nova aba', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://w.example');
    const fetchMock = vi.fn(
      async () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
    );
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();

    render(<NewsList items={[item('NT 2026.005', { link: NT })]} />);
    const viewUrl = `https://w.example/pdf?url=${encodeURIComponent(NT)}`;
    const anchor = screen.getByText('NT 2026.005').closest('a')!;
    expect(anchor).toHaveAttribute('href', viewUrl);
    expect(screen.getByText('Ler o PDF')).toBeInTheDocument();

    fireEvent.click(anchor);
    const dialog = screen.getByRole('dialog', { name: 'NT 2026.005' });
    expect(within(dialog).getByRole('link', { name: 'Baixar PDF' })).toHaveAttribute('href', NT);
    expect(within(dialog).getByRole('link', { name: 'Abrir em nova aba' })).toHaveAttribute(
      'href',
      viewUrl
    );
    expect(await within(dialog).findByTitle('NT 2026.005')).toHaveAttribute('src', 'blob:pdf');
    expect(fetchMock).toHaveBeenCalledWith(viewUrl, expect.anything());

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('quando o portal não entrega o arquivo, diz isso e mantém o Baixar', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://w.example');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 502 }))
    );
    render(<NewsList items={[item('NT 2026.005', { link: NT })]} />);
    fireEvent.click(screen.getByText('NT 2026.005').closest('a')!);
    expect(await screen.findByText('Não deu para abrir este PDF aqui.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Baixar PDF' })).toHaveAttribute('href', NT);
  });

  it('com Ctrl o link segue para a nova aba, sem abrir o visualizador', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://w.example');
    render(<NewsList items={[item('NT 2026.005', { link: NT })]} />);
    fireEvent.click(screen.getByText('NT 2026.005').closest('a')!, { ctrlKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('com cópia no site, abre a cópia; se ela faltar, tenta o Worker', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://w.example');
    const copy = `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}data/pdf/ab12.pdf`;
    const viaWorker = `https://w.example/pdf?url=${encodeURIComponent(NT)}`;
    const fetchMock = vi.fn(async (url: string) =>
      url === copy
        ? new Response('', { status: 404, headers: { 'Content-Type': 'text/html' } })
        : new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
    );
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();

    render(<NewsList items={[item('NT 2026.005', { link: NT, pdfCopy: 'ab12.pdf' })]} />);
    const anchor = screen.getByText('NT 2026.005').closest('a')!;
    expect(anchor).toHaveAttribute('href', copy);
    fireEvent.click(anchor);
    const dialog = screen.getByRole('dialog', { name: 'NT 2026.005' });
    expect(await within(dialog).findByTitle('NT 2026.005')).toHaveAttribute('src', 'blob:pdf');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([copy, viaWorker]);
    expect(within(dialog).getByRole('link', { name: 'Abrir em nova aba' })).toHaveAttribute(
      'href',
      viaWorker
    );
  });
});
