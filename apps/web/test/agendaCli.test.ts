import { describe, expect, it } from 'vitest';
import { run } from '@monitor-sefaz/cli';
import { DocumentType, type NewsItemDTO, type RolloutRowDTO } from '@monitor-sefaz/contracts';
import { buildAgenda } from '../src/lib/agenda.js';

/**
 * O CLI é publicado sem dependências, então copia as regras de data da agenda do site. Este
 * teste segura as duas juntas: mudou uma, mude a outra.
 */

const AT = '2026-12-18T15:00:00.000Z';
const TODAY = '2026-12-18';

const note = (title: string, rollout?: RolloutRowDTO[], over: Partial<NewsItemDTO> = {}) =>
  ({
    id: title,
    title,
    link: 'https://www.nfe.fazenda.gov.br/nt.pdf',
    source: 'Portal da NF-e',
    category: 'technical-note',
    documents: [DocumentType.NFe],
    publishedAt: '2026-12-01',
    firstSeenAt: AT,
    ...(rollout ? { rollout } : {}),
    ...over,
  }) satisfies NewsItemDTO;
const row = (
  version: string,
  homologation: string | null,
  production: string | null,
  scope: string | null = null
): RolloutRowDTO => ({ version, scope, homologation, production });
const notice = (number: string, publishedAt: string) =>
  note(`AVISO: datas da NT ${number} (${publishedAt})`, undefined, {
    category: 'news',
    publishedAt,
    dateNotice: [{ document: DocumentType.NFe, number }],
  });
const act = (title: string, publishedAt: string, date: string) =>
  note(title, undefined, {
    category: 'legislation',
    documents: [DocumentType.BPe],
    publishedAt,
    deadlines: [{ what: 'Transporte aquaviário', date }],
  });

const ITEMS: NewsItemDTO[] = [
  note('Nota Técnica 2026.011 v1.10', [
    row('1.00', '11/01/2027', '18/01/2027', 'Eventos'),
    row('1.00', null, '15/02/2027'),
    row('1.10', 'até 11/01/2027', '04 maio 2027', 'Regras'),
    row('1.10', null, '18/01/2027'),
  ]),
  note('Nota Técnica 2026.011 v1.08', [row('1.08', null, '10/02/2027')]),
  note('Nota Técnica 2026.011 v1.05', [row('1.05', null, '20/12/2026')]),
  note('Nota Técnica 2026.012 v.1.4', [row('1.40', '18/12/2026', '12/2026')]),
  note('Nota Técnica 2026.013 v1.00', [row('1.00', '17/12/2026', '11/2026')]),
  note('Nota Técnica 2026.014 v1.00', [row('1.00', null, '05/01/2027 e 12/01/2027')]),
  note('Nota Técnica 2026.015 v1.00', [row('1.00', null, '31/10//2027')]),
  note('Nota Técnica 2026.016 v1.00', [row('1.00', null, '31/02/2027')]),
  note('Nota Técnica 2026.017 v1.00', [row('1.00', null, 'Implementação futura')]),
  note('Nota Técnica 2026.018 v1.00', []),
  note('Nota Técnica 2026.019 v1.00'),
  note('Nota Técnica 2026.019 v1.00 (schemas)', undefined, { link: 'https://x.gov.br/pl.zip' }),
  note('Nota Técnica 2023.001 v1.00', undefined, { publishedAt: '2023-05-01' }),
  note('Nota Técnica 2026.020 v1.00', [row('1.00', null, '01/12/2026')]),
  notice('2026.020', '2026-12-10'),
  notice('2026.011', '2026-12-05'),
  notice('2026.011', '2026-12-12'),
  note('Nota Técnica 2026.021 v1.00', [row('1.00', null, '01/09/2026')], {
    publishedAt: '2026-08-01',
  }),
  notice('2026.021', '2026-09-01'),
  note('Nota Técnica 2026.011 v1.00', [row('1.00', null, '02/02/2027')], {
    documents: [DocumentType.CTe],
  }),
  note('Nota Técnica Conjunta DFe v1.00 - 01/12/2026', [row('1.00', '1/3/2027', null)], {
    documents: [DocumentType.MDFe, DocumentType.BPe],
  }),
  act('Ajuste SINIEF 01/26', '2026-01-10', '2027-01-01'),
  act('Ajuste SINIEF 30/26', '2026-10-10', '2027-07-01'),
];

interface View {
  entries: { type: string; date: string; until: boolean; older: boolean; title: string }[];
  noticed: { title: string }[];
  unread: { title: string }[];
}

async function cli(document: string): Promise<View> {
  const out: string[] = [];
  const doc = document === 'ALL' ? [] : ['--doc', document];
  await run(['agenda', ...doc, '--json'], {
    fetch: (async (url: unknown) =>
      Response.json(
        String(url).endsWith('news.json')
          ? { updatedAt: AT, items: ITEMS }
          : { updatedAt: AT, window: null, outages: [], notices: [] }
      )) as typeof fetch,
    stdout: (text) => void out.push(text),
    stderr: () => {},
    color: false,
    version: '0',
    now: () => Date.parse(AT),
  });
  return JSON.parse(out.join('')) as View;
}

describe('a agenda do CLI e a do site', () => {
  it.each(['ALL', DocumentType.NFe, DocumentType.CTe, DocumentType.MDFe, DocumentType.BPe])(
    'dizem o mesmo (%s)',
    async (document) => {
      const site = buildAgenda(ITEMS, TODAY, document as DocumentType | 'ALL');
      const view = await cli(document);
      const line = (type: string, date: string, until: boolean, older: boolean, title: string) =>
        [type, date, until, older, title].join('|');
      expect(
        view.entries.map((e) => line(e.type, e.date, e.until, e.older, e.title)).sort()
      ).toEqual(
        [
          ...[...site.homologation, ...site.production].map((e) =>
            line(e.kind, e.date, e.until, e.older, e.note.item.title)
          ),
          ...site.obligations.map((o) => line('obligation', o.date, false, false, o.item.title)),
        ].sort()
      );
      const titles = (list: { title: string }[]) => list.map((n) => n.title).sort();
      expect(titles(view.noticed)).toEqual(titles(site.noticed.map((n) => n.item)));
      expect(titles(view.unread)).toEqual(titles(site.unread.map((u) => u.note.item)));
    }
  );

  it('os casos do teste passam por todas as listas', () => {
    const site = buildAgenda(ITEMS, TODAY);
    expect(site.noticed).not.toHaveLength(0);
    expect(site.unread.length).toBeGreaterThan(3);
    expect(site.obligations.map((o) => o.date)).toEqual(['2027-07-01']);
    expect([...site.homologation, ...site.production].some((e) => e.older)).toBe(true);
  });
});
