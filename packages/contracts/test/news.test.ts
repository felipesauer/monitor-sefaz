import { describe, it, expect } from 'vitest';
import { compareNewsItems, newsFileSchema, newsSortKey } from '../src/news.js';

const SEEN = '2026-12-12T15:00:00.000Z';

describe('newsSortKey', () => {
  it('usa a data de publicação quando há', () => {
    expect(newsSortKey({ title: 'Informe', publishedAt: '2026-11-30', firstSeenAt: SEEN })).toBe(
      '2026-11-30'
    );
  });

  it('sem data, usa o ano do número da NT, e só depois o dia em que a coleta viu', () => {
    expect(
      newsSortKey({ title: 'Nota Técnica 2019.001', publishedAt: null, firstSeenAt: SEEN })
    ).toBe('2019-01-01');
    expect(
      newsSortKey({ title: 'Ajuste SINIEF 10/26', publishedAt: null, firstSeenAt: SEEN })
    ).toBe('2026-12-12');
  });
});

describe('compareNewsItems', () => {
  it('ordena da mais recente para a mais antiga e desempata pelo título', () => {
    const items = [
      { title: 'B', publishedAt: '2026-10-01', firstSeenAt: SEEN },
      { title: 'Nota Técnica 2018.001', publishedAt: null, firstSeenAt: SEEN },
      { title: 'A', publishedAt: '2026-10-01', firstSeenAt: SEEN },
      { title: 'C', publishedAt: '2026-12-01', firstSeenAt: SEEN },
    ];
    expect(items.sort(compareNewsItems).map((i) => i.title)).toEqual([
      'C',
      'A',
      'B',
      'Nota Técnica 2018.001',
    ]);
  });
});

describe('newsFileSchema', () => {
  it('aceita um feed válido e recusa categoria desconhecida', () => {
    const item = {
      id: 'x',
      title: 'Informe Técnico 2026.001',
      link: null,
      source: 'Portal da NF-e',
      category: 'technical-report',
      documents: ['NFe'],
      publishedAt: null,
      firstSeenAt: SEEN,
    };
    expect(newsFileSchema.safeParse({ updatedAt: SEEN, items: [item] }).success).toBe(true);
    expect(
      newsFileSchema.safeParse({ updatedAt: SEEN, items: [{ ...item, category: 'blog' }] }).success
    ).toBe(false);
  });
});
