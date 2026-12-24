import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import type { NewsItemDTO } from '../src/news.js';
import { latestNotes, noteKey, noteNumber, noteVersion } from '../src/note-versions.js';

const note = (title: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: null,
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: null,
  firstSeenAt: '2026-12-12T15:00:00.000Z',
  ...over,
});

describe('noteNumber e noteVersion', () => {
  it('leem os jeitos como os portais escrevem o título', () => {
    const titles: [string, string | null, string][] = [
      ['Nota Técnica 2025.002 v.1.50 - Publicada em 03/06/2026', '2025.002', '1.50'],
      ['Nota Técnica CT-e - Nota_Técnica_2025_001 - RTC_v1.14a - Publicada', '2025.001', '1.14a'],
      ['Nota Técnica 2020.002 NFF (Versão 1.05)', '2020.002', '1.05'],
      ['Nota Técnica 2021.001 [v1.02]', '2021.001', '1.02'],
      ['Nota Técnica 2023.003 v.1.4', '2023.003', '1.40'],
      ['Nota Técnica 2022.002 v1.02 - PAA', '2022.002', '1.02'],
      ['Nota Técnica 2026.001', '2026.001', ''],
      ['Nota Técnica DFe Conjunta - CNPJ Alfanumérico v1.00', null, '1.00'],
    ];
    for (const [title, number, version] of titles) {
      expect([noteNumber(title), noteVersion(title)], title).toEqual([number, version]);
    }
  });
});

describe('latestNotes', () => {
  it('fica com a versão mais nova de cada NT, sem misturar os documentos', () => {
    const items = [
      note('Nota Técnica 2023.003 v.1.4'),
      note('Nota Técnica 2023.003 v.1.30'),
      note('Nota Técnica 2026.004 v1.01'),
      note('Nota Técnica CT-e 2026.004 v1.02', { documents: [DocumentType.CTe] }),
      note('Aviso da NT 2026.004', { category: 'news' }),
    ];
    expect(latestNotes(items).map((i) => i.title)).toEqual([
      'Nota Técnica 2023.003 v.1.4',
      'Nota Técnica 2026.004 v1.01',
      'Nota Técnica CT-e 2026.004 v1.02',
    ]);
  });

  it('ignora o pacote de schemas, que repete o número e a versão da NT', () => {
    const items = [
      note('Nota Técnica 2026.004 RTC v1.02 (schemas)', {
        link: 'https://dfe-portal.svrs.rs.gov.br/x/?nomeArquivo=PL_NT2026.004_1.02.zip',
        publishedAt: '2026-12-20',
      }),
      note('Nota Técnica 2026.004 v1.02', { publishedAt: '2026-12-02' }),
    ];
    expect(latestNotes(items).map((i) => i.title)).toEqual(['Nota Técnica 2026.004 v1.02']);
  });

  it('sem a versão no título, vale a publicada por último', () => {
    const items = [
      note('Nota Técnica 2026.001 v1.00', { publishedAt: '2026-05-01' }),
      note('Nota Técnica 2026.001', { publishedAt: '2026-07-01' }),
    ];
    expect(latestNotes(items).map((i) => i.title)).toEqual(['Nota Técnica 2026.001']);
  });

  it('junta as versões de uma NT sem número pelo título', () => {
    expect(noteKey(note('Nota Técnica DFe Conjunta - CNPJ Alfanumérico v1.00'))).toBe(
      noteKey(note('Nota Técnica DFe Conjunta - CNPJ Alfanumérico v1.10 - Publicada em 01/02/2027'))
    );
  });
});
