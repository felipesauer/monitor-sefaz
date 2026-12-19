import { describe, expect, it, vi } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { NewsFileDTO, NewsItemDTO } from '@monitor-sefaz/contracts';
import { addRollouts, parseRolloutTable } from '../src/rollout.js';

const cell = (x: number, y: number, width: number, str: string) => ({ x, y, width, str });

/** O cabeçalho da tabela, nas posições da NT 2026.002 do BP-e. */
const HEADER = [
  cell(73, 715, 24, 'Versão'),
  cell(199, 715, 89, 'Histórico de atualizações'),
  cell(395, 715, 43, 'Implantação'),
  cell(392, 705, 49, 'Homologação'),
  cell(464, 715, 43, 'Implantação'),
  cell(469, 705, 34, 'Produção'),
];

describe('parseRolloutTable', () => {
  it('lê cada data na coluna certa, mesmo quando a de produção quebra em duas linhas', () => {
    const rows = parseRolloutTable([
      [
        ...HEADER,
        cell(78, 693, 14, '1.00'),
        cell(129, 693, 183, 'Obrigatoriedade do preenchimento'),
        cell(398, 693, 37, '01/07/2026'),
        cell(467, 693, 37, '03/08/2026'),
        cell(78, 677, 14, '1.00'),
        cell(129, 677, 214, 'Campo da inscrição SUFRAMA'),
        cell(398, 677, 37, '03/08/2026'),
        cell(467, 677, 37, '31/08/2026'),
        cell(78, 629, 14, '1.01'),
        cell(397, 629, 39, 'Implantada'),
        cell(459, 629, 54, 'Implementação'),
        cell(475, 619, 21, 'futura'),
        cell(71, 572, 7, '1'),
      ],
    ]);
    expect(rows).toEqual([
      {
        version: '1.00',
        scope: 'Obrigatoriedade do preenchimento',
        homologation: '01/07/2026',
        production: '03/08/2026',
      },
      {
        version: '1.00',
        scope: 'Campo da inscrição SUFRAMA',
        homologation: '03/08/2026',
        production: '31/08/2026',
      },
      {
        version: '1.01',
        scope: null,
        homologation: 'Implantada',
        production: 'Implementação futura',
      },
    ]);
  });

  it('segue a tabela na página seguinte e aceita a data por extenso', () => {
    const rows = parseRolloutTable([
      [cell(71, 681, 184, 'Sumário')],
      [...HEADER, cell(78, 693, 14, '1.00')],
      [
        cell(78, 740, 14, '1.14 a'),
        cell(395, 740, 44, '06 abril 2026'),
        cell(463, 740, 46, '04 maio 2026'),
      ],
      [cell(71, 700, 90, 'Introdução')],
    ]);
    expect(rows).toEqual([
      {
        version: '1.14 a',
        scope: null,
        homologation: '06 abril 2026',
        production: '04 maio 2026',
      },
    ]);
  });

  it('sem a tabela, devolve lista vazia', () => {
    expect(parseRolloutTable([[cell(71, 700, 90, 'Introdução')]])).toEqual([]);
  });
});

const note = (id: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id,
  title: `Nota Técnica ${id}`,
  link: `https://www.cte.fazenda.gov.br/${id}`,
  source: 'Portal do CT-e',
  category: 'technical-note',
  documents: [DocumentType.BPe],
  publishedAt: '2026-12-07',
  firstSeenAt: '2026-12-07T12:00:00.000Z',
  ...over,
});

describe('addRollouts', () => {
  const details = {
    rollout: [{ version: '1.00', scope: null, homologation: '02/2027', production: '03/2027' }],
    taxReform: true,
    note: { impact: ['tax' as const], changes: ['Cria o evento'], events: [], rules: [] },
  };
  const feed = (items: NewsItemDTO[]): NewsFileDTO => ({
    updatedAt: '2026-12-18T12:00:00.000Z',
    items,
  });

  it('lê só as NTs do BP-e que ainda não foram lidas', async () => {
    const download = vi.fn(() => Promise.resolve(new Uint8Array([1])));
    const result = await addRollouts(
      feed([
        note('nova'),
        note('lida', { note: { impact: [], changes: [], events: [], rules: [] } }),
        note('nfe', { documents: [DocumentType.NFe] }),
        note('aviso', { category: 'news' }),
      ]),
      download,
      () => Promise.resolve(details)
    );
    expect(download.mock.calls).toEqual([['https://www.cte.fazenda.gov.br/nova']]);
    expect(result.added).toBe(1);
    expect(result.feed.items[0]).toMatchObject(details);
  });

  it('a NT que falha fica sem cronograma, para a próxima rodada, e não derruba as outras', async () => {
    const download = (url: string) =>
      url.endsWith('ruim')
        ? Promise.reject(new Error('timeout'))
        : Promise.resolve(new Uint8Array([1]));
    const result = await addRollouts(feed([note('ruim'), note('boa')]), download, () =>
      Promise.resolve(details)
    );
    expect(result.failed).toEqual(['Nota Técnica ruim: timeout']);
    expect(result.feed.items[0]!.rollout).toBeUndefined();
    expect(result.feed.items[1]!.rollout).toEqual(details.rollout);
  });

  it('com o portal fora, para depois de três falhas seguidas', async () => {
    const download = vi.fn(() => Promise.reject(new Error('timeout')));
    await addRollouts(feed(['a', 'b', 'c', 'd', 'e'].map((id) => note(id))), download);
    expect(download).toHaveBeenCalledTimes(3);
  });
});
