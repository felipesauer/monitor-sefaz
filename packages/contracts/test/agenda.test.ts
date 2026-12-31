import { describe, expect, it } from 'vitest';
import {
  agendaDocumentLabel,
  agendaNotes,
  DocumentType,
  exactRolloutDate,
  noteEntries,
  rolloutDate,
  rolloutDates,
  type NewsItemDTO,
  type RolloutRowDTO,
} from '../src/index.js';

const row = (
  version: string,
  homologation: string | null,
  production: string | null,
  scope: string | null = null
): RolloutRowDTO => ({ version, scope, homologation, production });

const note = (title: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: 'https://www.nfe.fazenda.gov.br/nt.pdf',
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: '2026-12-01',
  firstSeenAt: '2026-12-01T12:00:00.000Z',
  ...over,
});

describe('rolloutDate', () => {
  it('lê a data como a NT a escreve', () => {
    expect(rolloutDate('14/12/2026')).toBe('2026-12-14');
    expect(rolloutDate('até 4/5/2026')).toBe('2026-05-04');
    expect(rolloutDate('04 maio 2026')).toBe('2026-05-04');
    expect(rolloutDate('03/2027')).toBe('2027-03');
    expect(rolloutDate('Implementação futura')).toBeNull();
    expect(rolloutDate(null)).toBeNull();
  });
});

describe('exactRolloutDate', () => {
  it('só dá a data quando a célula traz uma, e ela existe', () => {
    expect(exactRolloutDate('11/01/2027')).toBe('2027-01-11');
    expect(exactRolloutDate('11/01/2027 e 18/01/2027')).toBeNull();
    expect(exactRolloutDate('31/02/2027')).toBeNull();
    expect(exactRolloutDate('Implantada')).toBeNull();
    expect(rolloutDates('11/01/2027 e 18/01/2027')).toEqual(['2027-01-11', '2027-01-18']);
  });
});

describe('agendaDocumentLabel', () => {
  it('a NF-e leva a NFC-e junto; os outros, a sigla', () => {
    expect(agendaDocumentLabel(DocumentType.NFe)).toBe('NF-e e NFC-e');
    expect(agendaDocumentLabel(DocumentType.CTe)).toBe('CT-e');
  });
});

describe('agendaNotes e noteEntries', () => {
  const items = [
    note('Nota Técnica 2026.011 v1.10', {
      publishedAt: '2026-12-10',
      rollout: [row('1.00', '11/01/2027', '18/01/2027'), row('1.10', null, 'até 25/01/2027')],
    }),
    note('Nota Técnica 2026.011 v1.00', { rollout: [row('1.00', '04/01/2027', null)] }),
    note('AVISO: datas da NT 2026.011', {
      category: 'news',
      publishedAt: '2026-12-20',
      dateNotice: [{ document: DocumentType.NFe, number: '2026.011' }],
    }),
  ];

  it('fica com a versão mais nova, com nome e aviso posterior', () => {
    const notes = agendaNotes(items);
    expect(notes.map((n) => [n.name, n.version, n.notice?.title])).toEqual([
      ['NF-e e NFC-e, NT 2026.011', '1.10', 'AVISO: datas da NT 2026.011'],
    ]);
  });

  it('dá as datas da tabela, com o "até" e as de versões anteriores marcadas', () => {
    const entries = noteEntries(agendaNotes(items)[0]!);
    expect(entries.map((e) => [e.kind, e.date, e.until, e.older])).toEqual([
      ['homologation', '2027-01-11', false, true],
      ['production', '2027-01-18', false, true],
      ['production', '2027-01-25', true, false],
    ]);
  });
});
