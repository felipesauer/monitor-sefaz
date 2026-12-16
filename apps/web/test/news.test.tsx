import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import { NewsList } from '../src/components/NewsList.js';
import {
  filterNews,
  formatNewsDate,
  newsDateLabel,
  newsDay,
  safeNewsLink,
} from '../src/lib/news.js';

const item = (title: string, overrides: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: null,
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: ['NFe'],
  publishedAt: '2026-12-10',
  firstSeenAt: '2026-12-11T15:00:00.000Z',
  ...overrides,
});

describe('filterNews', () => {
  const items = [
    item('NT NF-e'),
    item('Ajuste', { category: 'legislation', documents: [] }),
    item('NT CT-e', { documents: ['CTe'] }),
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
    expect(newsDateLabel({ publishedAt: '2026-12-10', firstSeenAt: '' })).toBe('10/12/2026');
    expect(newsDateLabel({ publishedAt: null, firstSeenAt: '2026-12-12T01:00:00.000Z' })).toBe(
      'visto em 11/12/2026'
    );
  });
});

describe('newsDay', () => {
  it('dá o dia e o mês abreviado, da publicação ou de quando foi visto', () => {
    expect(newsDay({ publishedAt: '2026-12-05', firstSeenAt: '' })).toEqual({
      day: '05',
      month: 'dez',
    });
    expect(newsDay({ publishedAt: null, firstSeenAt: '2026-01-12T01:00:00.000Z' })).toEqual({
      day: '11',
      month: 'jan',
    });
  });
});

describe('NewsList', () => {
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
          item('Nota do CT-e', { documents: ['CTe'] }),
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
  it('aponta o RSS geral das ocorrências e oferece copiar o endereço', async () => {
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
