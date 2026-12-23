import { describe, it, expect } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { NewsFileDTO, NewsItemDTO } from '@monitor-sefaz/contracts';
import { MAX_PUBLICATIONS_PER_READ } from '../src/burst.js';
import { publicationEvents } from '../src/news.js';

const BEFORE = '2026-12-15T12:00:00.000Z';
const NOW = '2026-12-15T13:00:00.000Z';

function item(over: Partial<NewsItemDTO> & { title: string }): NewsItemDTO {
  return {
    id: over.title,
    link: null,
    source: 'Portal da NF-e',
    category: 'legislation',
    documents: [],
    publishedAt: null,
    firstSeenAt: BEFORE,
    ...over,
  };
}

const old = [
  item({ title: 'Ajuste SINIEF 10/2026' }),
  item({ title: 'Informe Técnico 2026.001', category: 'technical-report' }),
];
const known: NewsFileDTO = { updatedAt: BEFORE, items: old };

describe('publicationEvents', () => {
  it('avisa os Ajustes SINIEF e Informes Técnicos que entraram nesta leitura', () => {
    const next: NewsFileDTO = {
      updatedAt: NOW,
      items: [
        item({
          title: 'Ajuste SINIEF 12/2026',
          link: 'https://www.nfe.fazenda.gov.br/x',
          documents: [DocumentType.NFe, DocumentType.NFCe],
          publishedAt: '2026-12-15',
          firstSeenAt: NOW,
        }),
        item({ title: 'Informe Técnico 2026.002', category: 'technical-report', firstSeenAt: NOW }),
        ...old,
      ],
    };
    const { events, skipped } = publicationEvents(known, next);
    expect(skipped).toEqual([]);
    expect(events).toEqual([
      {
        type: 'OFFICIAL_PUBLICATION',
        occurredAt: NOW,
        payload: {
          category: 'legislation',
          title: 'Ajuste SINIEF 12/2026',
          link: 'https://www.nfe.fazenda.gov.br/x',
          documents: ['NFe', 'NFCe'],
          publishedAt: '2026-12-15',
        },
      },
      expect.objectContaining({
        payload: expect.objectContaining({
          category: 'technical-report',
          title: 'Informe Técnico 2026.002',
        }),
      }),
    ]);
  });

  it('não avisa Nota Técnica (tem aviso próprio) nem notícia da Receita', () => {
    const next: NewsFileDTO = {
      updatedAt: NOW,
      items: [
        item({ title: 'NT 2026.010', category: 'technical-note', firstSeenAt: NOW }),
        item({ title: 'Receita lança...', category: 'news', firstSeenAt: NOW }),
        ...old,
      ],
    };
    expect(publicationEvents(known, next).events).toEqual([]);
  });

  it('a primeira leitura de uma categoria só semeia', () => {
    const next: NewsFileDTO = {
      updatedAt: NOW,
      items: [item({ title: 'Ajuste SINIEF 12/2026', firstSeenAt: NOW })],
    };
    const { events, skipped } = publicationEvents({ updatedAt: BEFORE, items: [] }, next);
    expect(events).toEqual([]);
    expect(skipped).toEqual([{ category: 'legislation', reason: 'primeira leitura, só semeia' }]);
  });

  it('muitas novas de uma vez viram um aviso só, resumido', () => {
    const many = Array.from({ length: MAX_PUBLICATIONS_PER_READ + 1 }, (_, i) =>
      item({
        title: `Ajuste SINIEF ${i + 30}/2026`,
        link: `https://www.nfe.fazenda.gov.br/${i}`,
        documents: i % 2 ? [DocumentType.NFe] : [DocumentType.CTe],
        firstSeenAt: NOW,
      })
    );
    const { events, skipped } = publicationEvents(known, {
      updatedAt: NOW,
      items: [...many, ...old],
    });
    expect(skipped).toEqual([]);
    expect(events).toEqual([
      {
        type: 'OFFICIAL_PUBLICATION',
        occurredAt: NOW,
        payload: {
          category: 'legislation',
          title:
            '6 publicações novas de uma vez: Ajuste SINIEF 30/2026; Ajuste SINIEF 31/2026; ' +
            'Ajuste SINIEF 32/2026 e mais 3',
          link: null,
          count: 6,
          items: many.map(({ title, link }) => ({ title, link })),
          documents: ['NFe', 'CTe'],
          publishedAt: null,
        },
      },
    ]);
  });
});
