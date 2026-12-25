import { describe, expect, it } from 'vitest';
import { DocumentType, type NewsItemDTO, type RolloutRowDTO } from '@monitor-sefaz/contracts';
import { bpeSchedule, rolloutDate, rolloutPhase } from '../src/lib/bpe.js';
import { renderTopicFeeds } from '../src/lib/topicFeeds.js';
import { TOPIC_FEEDS } from '../src/lib/feedPaths.js';

const row = (production: string | null, version = '1.00'): RolloutRowDTO => ({
  version,
  scope: null,
  homologation: 'Implantada',
  production,
});

const note = (
  title: string,
  production: string | null,
  over: Partial<NewsItemDTO> = {}
): NewsItemDTO => ({
  id: title,
  title,
  link: 'https://www.cte.fazenda.gov.br/nt',
  source: 'Portal do CT-e',
  category: 'technical-note',
  documents: [DocumentType.BPe],
  publishedAt: '2026-12-03',
  firstSeenAt: '2026-12-03T12:00:00.000Z',
  rollout: [row(production)],
  ...over,
});

describe('rolloutDate', () => {
  it.each([
    ['14/12/2026', '2026-12-14'],
    ['Até 26/10/2026', '2026-10-26'],
    ['04 maio 2026', '2026-05-04'],
    ['03/2027', '2027-03'],
    ['Implantada', null],
    ['Implementação futura', null],
    [null, null],
  ])('%s → %s', (text, expected) => {
    expect(rolloutDate(text)).toBe(expected);
  });
});

describe('rolloutPhase', () => {
  it.each([
    ['19/12/2026', 'upcoming'],
    ['18/12/2026', 'today'],
    ['17/12/2026', 'live'],
    ['12/2026', 'upcoming'],
    ['11/2026', 'live'],
    ['Já implantado', 'live'],
    ['Implementação futura', 'undated'],
  ] as const)('%s em 18/12/2026 → %s', (text, expected) => {
    expect(rolloutPhase(text, '2026-12-18')).toBe(expected);
  });
});

const ITEMS = [
  note('Nota Técnica BP-e 2026.004 v1.01 - Publicada em 30/10/2026', '16/11/2026'),
  note('Nota Técnica BP-e 2026.004_v1.02 - Publicada em 03/12/2026', '14/12/2026'),
  note('Nota Técnica BP-e 2026.006 v1.00 - Publicada em 07/12/2026', '03/2027', {
    taxReform: true,
  }),
  note('Nota Técnica BP-e 2026.002 v.1.01 - Publicada em 04/08/2026', 'Implementação futura'),
  note('Nota Técnica 2026.013 v.1.00', '01/02/2027', { documents: [DocumentType.NFe] }),
];

describe('bpeSchedule', () => {
  it('fica com a versão mais nova de cada NT do BP-e, as próximas primeiro', () => {
    expect(bpeSchedule(ITEMS, '2026-12-18').map((n) => [n.number, n.version, n.phase])).toEqual([
      ['2026.006', '1.00', 'upcoming'],
      ['2026.002', '1.01', 'undated'],
      ['2026.004', '1.02', 'live'],
    ]);
  });

  it('põe a que entra hoje antes das próximas', () => {
    expect(bpeSchedule(ITEMS, '2026-12-14').map((n) => [n.number, n.phase])).toEqual([
      ['2026.004', 'today'],
      ['2026.006', 'upcoming'],
      ['2026.002', 'undated'],
    ]);
  });

  it('prefere a correção "1.14a" à "1.14" do mesmo dia', () => {
    const items = ['RTC_v1.14a', 'RTC_v1.14'].map((v) =>
      note(
        `Nota Técnica BPe - Nota_Técnica_2025_001 - ${v} - Publicada em 07/04/2026`,
        '04/05/2026'
      )
    );
    expect(bpeSchedule(items, '2026-12-18').map((n) => n.version)).toEqual(['1.14a']);
  });

  it('lê a versão como a Agenda: "v.1.4" é mais nova que "v1.30"', () => {
    const items = [
      note('Nota Técnica BP-e 2026.004 v1.30 - Publicada em 30/10/2026', '16/11/2026'),
      note('Nota Técnica BP-e 2026.004 v.1.4 - Publicada em 03/12/2026', '14/12/2026'),
    ];
    const schedule = bpeSchedule(items, '2026-12-01');
    expect(schedule.map((n) => [n.version, n.current.production])).toEqual([
      ['1.40', '14/12/2026'],
    ]);
  });
});

describe('renderTopicFeeds', () => {
  const NOW = '2026-12-18T12:00:00.000Z';
  const run = (document: string) => ({
    id: `${document}:SP`,
    authorizer: 'SP',
    state: 'DOWN' as const,
    start: '2026-12-18T10:00:00.000Z',
    end: null,
  });
  const table: NewsItemDTO = {
    id: 'cclasstrib|2026-12-18T11:00:00.000Z',
    title: 'Tabela cClassTrib do IBS/CBS em 18/12/2026: entrou 200099',
    link: 'https://dfe-portal.svrs.rs.gov.br/DFE/TabelaClassificacaoTributaria',
    source: 'Portal DF-e do SVRS',
    category: 'technical-report',
    documents: [DocumentType.NFe],
    publishedAt: null,
    firstSeenAt: '2026-12-18T11:00:00.000Z',
    summary: 'Entrou 200099: código novo.',
  };
  const files = new Map(
    renderTopicFeeds(
      { v: 1, since: '2026-12-01T00:00:00.000Z', updatedAt: NOW, runs: [run('BPe'), run('NFe')] },
      Date.parse(NOW),
      [...ITEMS, table],
      'https://exemplo.com.br/'
    ).map((f) => [f.path, f.content])
  );
  const titles = (path: string) =>
    [...files.get(path)!.matchAll(/<item>\s*<title>([^<]+)</g)].map((m) => m[1]);

  it('no de falhas, só as do BP-e', () => {
    expect(titles(TOPIC_FEEDS.bpeIncidents.path)).toEqual(['[BP-e] SEFAZ-SP: indisponível']);
  });

  it('no de produção, a data de cada NT e o aviso no dia em que ela chega', () => {
    expect(titles(TOPIC_FEEDS.bpeProduction.path)).toEqual([
      'BP-e: NT 2026.004 v1.02: data de produção prevista para hoje',
      'BP-e: NT 2026.006 v1.00, produção prevista: 03/2027',
      'BP-e: NT 2026.002 v1.01, produção prevista: Implementação futura',
      'BP-e: NT 2026.004 v1.02, produção prevista: 14/12/2026',
    ]);
  });

  it('no da reforma, só o que trata dela; no geral do BP-e, tudo', () => {
    expect(titles(TOPIC_FEEDS.bpeTaxReform.path)).toHaveLength(1);
    expect(titles(TOPIC_FEEDS.bpe.path)).toHaveLength(1 + 4 + 4);
    expect(titles(TOPIC_FEEDS.technicalNotes.path)).toHaveLength(ITEMS.length);
  });

  it('no da tabela de cClassTrib, só as mudanças dela, com o resumo', () => {
    expect(titles(TOPIC_FEEDS.classTrib.path)).toEqual([table.title]);
    expect(files.get(TOPIC_FEEDS.classTrib.path)).toContain('Entrou 200099: código novo.');
  });
});
