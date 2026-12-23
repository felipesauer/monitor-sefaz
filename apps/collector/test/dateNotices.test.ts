import { describe, expect, it } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import { citedNotes, dateNoticeSources, svrsNoticeNumber } from '../src/dateNotices.js';
import { reconcileNews, type NewsCandidate } from '../src/news.js';

const cited = (title: string, body?: string) =>
  citedNotes(title, body).map((note) => `${note.document} ${note.number}`);

/** Trechos dos avisos reais do SVRS de outubro e novembro de 2026. */
describe('citedNotes', () => {
  it('lê o documento antes do número, nos dois jeitos do portal', () => {
    expect(
      cited(
        'AVISO: Alteração em datas de implantação de Notas Técnicas',
        'As NTs abaixo terão suas datas de implantação em produção postergadas de 16-nov PARA 14-DEZ: ' +
          '- NF-e NT 2026.005 v1.00 (Simples Nacional) - CTe_Nota_Tecnica_2026_004_v1.01 ' +
          '- NFCom_Nota_Tecnica_2026_005_SN_v1.00'
      )
    ).toEqual(['NFe 2026.005', 'CTe 2026.004', 'NFCom 2026.005']);
  });

  it('lê o documento depois de uma lista de números', () => {
    expect(
      cited(
        'Alteração em datas de implantação',
        'Foram postergadas as NTs 2026.008 v1.00, 2025.002 v1.52, e 2026.007 v1.10, de NF-e/NFC-e.'
      )
    ).toEqual([
      'NFe 2026.008',
      'NFCe 2026.008',
      'NFe 2025.002',
      'NFCe 2025.002',
      'NFe 2026.007',
      'NFCe 2026.007',
    ]);
    expect(
      cited(
        'Alteração de data',
        'Prorrogadas as NTs 2026.004 de CTe, BPe, NFCom, NF3e, NFAg e NFGas'
      )
    ).toEqual(['CTe 2026.004', 'BPe 2026.004', 'NFCom 2026.004', 'NF3e 2026.004']);
  });

  it('não confunde a NF-e ABI, a NFAg e a NFGas com os documentos do monitor', () => {
    expect(cited('Datas adiadas', 'NT 2026.001 v1.00 de NFe ABI')).toEqual([]);
    expect(cited('Datas adiadas', 'NFGas_Nota_Tecnica_2026_004_v1.01')).toEqual([]);
  });

  it('o número sem documento por perto vale para os documentos do aviso', () => {
    expect(cited('MDF-e: prazo prorrogado', 'A NT 2026.001 passa a valer em julho.')).toEqual([
      'MDFe 2026.001',
    ]);
  });

  it('aviso que não mexe em data, ou não cita NT, fica de fora', () => {
    expect(cited('Publicada a NT 2026.004 do CT-e')).toEqual([]);
    expect(cited('Manutenção do CT-e adiada')).toEqual([]);
  });
});

describe('avisos de data no feed', () => {
  const EMPTY = { updatedAt: '2026-11-01T00:00:00.000Z', items: [] };
  const notice = (page: string, over: Partial<NewsCandidate> = {}): NewsCandidate => ({
    title: 'AVISO: Alteração em datas de implantação de Notas Técnicas',
    link: `https://dfe-portal.svrs.rs.gov.br/${page}/Avisos/3022`,
    source: 'Portal DF-e do SVRS',
    category: 'news',
    publishedAt: '2026-11-12',
    summary: 'Terão suas datas postergadas: - NF-e NT 2026.005 v1.00 - CTe NT 2026.004 v1.01',
    ...over,
  });

  it('o mesmo aviso na página de vários documentos entra uma vez, com as NTs citadas', () => {
    const feed = reconcileNews(
      EMPTY,
      [notice('Bpe', { documents: [DocumentType.BPe] }), notice('Nfe'), notice('Mdfe')],
      '2026-11-12T12:00:00.000Z'
    );
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({
      documents: ['NFe', 'CTe', 'BPe'],
      dateNotice: [
        { document: 'NFe', number: '2026.005' },
        { document: 'CTe', number: '2026.004' },
      ],
    });
    const again = reconcileNews(feed, [notice('Cte')], '2026-11-13T12:00:00.000Z');
    expect(again.items).toHaveLength(1);
    expect(again.items[0]!.firstSeenAt).toBe('2026-11-12T12:00:00.000Z');
  });

  it('outro aviso com o mesmo título, de outro dia, é outro adiamento', () => {
    const second = notice('Nfe', {
      link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3050',
      publishedAt: '2026-12-01',
    });
    const now = '2026-12-02T12:00:00.000Z';
    expect(reconcileNews(EMPTY, [notice('Nfe'), second], now).items).toHaveLength(2);
  });

  it('uma notícia que cita NT e adiamento não é um aviso do portal', () => {
    const news = notice('Nfe', { source: 'Receita Federal', link: 'https://www.gov.br/n' });
    expect(reconcileNews(EMPTY, [news], '2026-11-12T12:00:00.000Z').items[0]).not.toHaveProperty(
      'dateNotice'
    );
  });

  it('as fontes deixam de fora os avisos antigos e os que não mexem em data', () => {
    const source = dateNoticeSources(new Date('2026-12-18T12:00:00Z'))[0]!;
    const entry = (over: object) => ({
      title: 'Adiada a NT 2026.004 do CT-e',
      link: null,
      publishedAt: '2026-11-12',
      ...over,
    });
    expect(source.only!(entry({}))).toBe(true);
    expect(source.only!(entry({ publishedAt: '2020-06-19' }))).toBe(false);
    expect(source.only!(entry({ title: 'Nova regra da NT 2026.004 do CT-e' }))).toBe(false);
  });

  it('reconhece o número do aviso só no portal do SVRS', () => {
    expect(svrsNoticeNumber('https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022')).toBe('3022');
    expect(svrsNoticeNumber('https://exemplo.com/Nfe/Avisos/3022')).toBeNull();
    expect(svrsNoticeNumber(null)).toBeNull();
  });
});
