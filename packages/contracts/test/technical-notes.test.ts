import { describe, it, expect } from 'vitest';
import { compareTechnicalNotes, technicalNoteSortKey } from '../src/technical-notes.js';

const SEEN = '2026-12-07T15:00:00.000Z';

describe('technicalNoteSortKey', () => {
  it('usa a data de publicação quando há', () => {
    expect(
      technicalNoteSortKey({ title: 'NT 2026.010', publishedAt: '2026-12-07', firstSeenAt: SEEN })
    ).toBe('2026-12-07');
  });

  it('sem data, usa o ano do número da NT', () => {
    expect(technicalNoteSortKey({ title: 'Nota Técnica 2018.001', firstSeenAt: SEEN })).toBe(
      '2018-01-01'
    );
  });

  it('sem data nem número, usa o dia em que o monitor viu', () => {
    expect(
      technicalNoteSortKey({ title: 'NT Conjunta', publishedAt: null, firstSeenAt: SEEN })
    ).toBe('2026-12-07');
  });
});

describe('compareTechnicalNotes', () => {
  it('ordena da mais recente para a mais antiga, com a NT antiga sem data no lugar certo', () => {
    const notes = [
      { title: 'Nota Técnica 2018.001', firstSeenAt: SEEN },
      { title: 'NT 2026.006', publishedAt: '2026-12-07', firstSeenAt: SEEN },
      { title: 'NT 2020.001', publishedAt: '2020-08-26', firstSeenAt: SEEN },
    ];
    expect(notes.sort(compareTechnicalNotes).map((n) => n.title)).toEqual([
      'NT 2026.006',
      'NT 2020.001',
      'Nota Técnica 2018.001',
    ]);
  });
});
