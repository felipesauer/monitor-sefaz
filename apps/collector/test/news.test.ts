import { describe, it, expect } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { NewsFileDTO } from '@monitor-sefaz/contracts';
import {
  detectDocuments,
  isAboutDfe,
  newsId,
  NEWS_MIN_PER_CATEGORY,
  reconcileNews,
  shouldRefreshNews,
  technicalNotesToNews,
  type NewsCandidate,
} from '../src/news.js';
import { normalizeLink } from '../src/normalizeLink.js';

const AT = '2026-12-12T12:00:00.000Z';
const LATER = '2026-12-12T13:00:00.000Z';
const EMPTY: NewsFileDTO = { updatedAt: new Date(0).toISOString(), items: [] };

const candidate = (over: Partial<NewsCandidate> & { title: string }): NewsCandidate => ({
  link: null,
  source: 'Portal da NF-e',
  category: 'technical-report',
  publishedAt: null,
  ...over,
});

describe('detectDocuments', () => {
  it('acha as siglas no título sem confundir NF-e com NFC-e ou NF3e', () => {
    expect(detectDocuments('NT conjunta NF-e/NFC-e')).toEqual([
      DocumentType.NFe,
      DocumentType.NFCe,
    ]);
    expect(detectDocuments('Leiaute da NFC-e')).toEqual([DocumentType.NFCe]);
    expect(detectDocuments('NF3e e NFCom: novos campos')).toEqual([
      DocumentType.NFCom,
      DocumentType.NF3e,
    ]);
    expect(detectDocuments('CT-e, MDF-e, BP-e e DC-e')).toEqual([
      DocumentType.CTe,
      DocumentType.MDFe,
      DocumentType.DCe,
      DocumentType.BPe,
    ]);
    expect(detectDocuments('Ajuste SINIEF 10/26')).toEqual([]);
  });
});

// Os casos da issue #305, com um resumo que cita a reforma de passagem.
const OFF_TOPIC = [
  'Cidadania Fiscal da Receita Federal participa de painel em evento do Grupo de Trabalho 66 (GT66)',
  'CGIBS participa do Congresso de Direito Tributário do CODECON/SP',
  'Comitê Gestor do IBS e União assinam contrato de operação de crédito para financiar a implantação do órgão',
  'Sped',
  'Receita Federal informa parada programada do Sistema de Leilão Eletrônico',
];

// Títulos publicados pela Receita, pela Fazenda e pelo CGIBS em 2026.
const ON_TOPIC = [
  'Nota fiscal de serviço nacional ganha novo modelo em dezembro com regras da reforma tributária',
  'Reforma Tributária: Receita Federal e Comitê Gestor do IBS consolidam regras sobre documentos fiscais eletrônicos',
  'CBS: o que muda no seu dia a dia em 2027',
  'Regulamento do Imposto Sobre Bens e Serviços é publicado pelo CGIBS e marca avanço da Reforma Tributária',
  'Reforma tributária: Comitê Gestor inicia série de lives para orientar empresas que participam do projeto piloto do IBS',
  'Liberadas novas APIs para Apuração de CBS',
  'Mudança na emissão de notas fiscais',
];

describe('isAboutDfe', () => {
  it.each(OFF_TOPIC)('recusa a notícia sobre o próprio órgão: %s', (title) => {
    const summary = 'O encontro tratou da reforma tributária, do IBS e da CBS.';
    expect(isAboutDfe({ title, summary })).toBe(false);
  });

  it.each(ON_TOPIC)('aceita: %s', (title) => {
    expect(isAboutDfe({ title })).toBe(true);
  });

  it('no resumo, exige um termo de documento fiscal ou dois do entorno', () => {
    const title = 'Prazo para adesão termina nesta semana';
    expect(isAboutDfe({ title, summary: 'Quem emite NF-e precisa se adaptar.' })).toBe(true);
    expect(isAboutDfe({ title, summary: 'Vale para o IBS e para a CBS.' })).toBe(true);
    expect(isAboutDfe({ title, summary: 'O IBS foi citado no encontro. IBS de novo.' })).toBe(
      false
    );
    expect(isAboutDfe({ title: 'Receita apreende carga em ônibus de turismo' })).toBe(false);
  });

  it('um termo de documento fiscal no título vale mais que o de evento', () => {
    expect(isAboutDfe({ title: 'Receita participa de testes da nova NF-e' })).toBe(true);
  });
});

describe('normalizeLink e newsId', () => {
  it('tira o AspxAutoDetectCookieSupport e a barra final', () => {
    expect(
      normalizeLink(
        'https://WWW.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=abc%3D&AspxAutoDetectCookieSupport=1'
      )
    ).toBe('https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=abc%3D');
    expect(normalizeLink('https://exemplo.org/a/')).toBe('https://exemplo.org/a');
  });

  it('sem link, a chave é a fonte com o título normalizado', () => {
    expect(newsId({ link: null, source: 'Portal da NF-e', title: 'Informe  Técnico' })).toBe(
      'Portal da NF-e|informe tecnico'
    );
  });
});

describe('technicalNotesToNews', () => {
  it('leva o documento e a fonte da NT pelo portal onde ela está', () => {
    const items = technicalNotesToNews([
      {
        title: 'Nota Técnica CT-e 2026.004',
        link: 'https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=x',
        firstSeenAt: AT,
        document: DocumentType.CTe,
        publishedAt: '2026-12-03',
      },
      { title: 'NT antiga', link: null, firstSeenAt: AT },
      { title: 'Nota Técnica 2023.002 - Publicada em 27/10/2026', link: null, firstSeenAt: AT },
    ]);
    expect(items[0]).toMatchObject({
      source: 'Portal do CT-e',
      category: 'technical-note',
      documents: [DocumentType.CTe],
      publishedAt: '2026-12-03',
    });
    expect(items[1]).toMatchObject({
      source: 'Portal da NF-e',
      documents: [DocumentType.NFe],
      publishedAt: null,
    });
    expect(items[2]?.publishedAt).toBe('2026-10-27');
  });
});

describe('reconcileNews', () => {
  it('cria o feed com id, documentos detectados e o momento em que viu', () => {
    const file = reconcileNews(
      EMPTY,
      [candidate({ title: 'Informe Técnico 2026.001 NFC-e', link: 'https://exemplo.org/i1' })],
      AT
    );
    expect(file.updatedAt).toBe(AT);
    expect(file.items).toEqual([
      {
        id: 'https://exemplo.org/i1',
        title: 'Informe Técnico 2026.001 NFC-e',
        link: 'https://exemplo.org/i1',
        source: 'Portal da NF-e',
        category: 'technical-report',
        documents: [DocumentType.NFCe],
        publishedAt: null,
        firstSeenAt: AT,
      },
    ]);
  });

  it('não repete a publicação: mesmo link, ou mesmo título em outra fonte', () => {
    const file = reconcileNews(
      EMPTY,
      [
        candidate({ title: 'A', link: 'https://exemplo.org/a' }),
        candidate({ title: 'A (cópia)', link: 'https://exemplo.org/a/' }),
        candidate({ title: 'Ajuste SINIEF 10/26', source: 'Portal da NF-e' }),
        candidate({ title: 'Ajuste  SINIEF 10/26', source: 'Receita Federal', category: 'news' }),
      ],
      AT
    );
    expect(file.items.map((i) => i.title).sort()).toEqual(['A', 'Ajuste SINIEF 10/26']);
  });

  it('tira do feed o que já tinha entrado fora do assunto, só das fontes generalistas', () => {
    const [title] = OFF_TOPIC as [string];
    const known = reconcileNews(
      EMPTY,
      [
        candidate({ title, source: 'Receita Federal', category: 'news' }),
        candidate({
          title: 'Prazo final para adesão',
          source: 'Receita Federal',
          category: 'news',
        }),
        candidate({ title: 'Schemas', source: 'Portal do BP-e (SVRS)', category: 'news' }),
      ],
      AT
    );
    expect(known.items).toHaveLength(3);
    const { items } = reconcileNews(known, [], LATER);
    expect(items.map((i) => i.title).sort()).toEqual(['Prazo final para adesão', 'Schemas']);
  });

  it('NTs de documentos diferentes com o mesmo título entram as duas', () => {
    const title = 'Nota Técnica 2026.004 v1.02 - Publicada em 02/12/2026';
    const file = reconcileNews(
      EMPTY,
      [
        candidate({ title, link: 'https://e.org/nf3e', documents: [DocumentType.NF3e] }),
        candidate({ title, link: 'https://e.org/nfcom', documents: [DocumentType.NFCom] }),
      ],
      AT
    );
    expect(file.items.map((i) => i.documents)).toEqual([[DocumentType.NF3e], [DocumentType.NFCom]]);
  });

  it('um ato antigo que a coleta vê hoje não vai para o topo', () => {
    const file = reconcileNews(
      EMPTY,
      [
        candidate({ title: 'Ajuste SINIEF 01/20', link: 'https://e.org/a' }),
        candidate({ title: 'Informe novo', link: 'https://e.org/i', publishedAt: '2026-10-30' }),
      ],
      AT
    );
    expect(file.items.map((i) => i.title)).toEqual(['Informe novo', 'Ajuste SINIEF 01/20']);
  });

  it('no limite, os Ajustes SINIEF não somem atrás de Notas Técnicas mais novas', () => {
    const notes = Array.from({ length: 30 }, (_, i) =>
      candidate({
        title: `Nota Técnica 2026.${String(i).padStart(3, '0')}`,
        link: `https://e.org/nt${i}`,
        category: 'technical-note',
        publishedAt: `2026-${String((i % 12) + 1).padStart(2, '0')}-10`,
      })
    );
    const acts = Array.from({ length: 12 }, (_, i) =>
      candidate({
        title: `Ajuste SINIEF ${i + 1}/24`,
        link: `https://e.org/aj${i}`,
        category: 'legislation',
      })
    );
    const file = reconcileNews(EMPTY, [...notes, ...acts], AT, 20);
    const byCategory = (c: string) => file.items.filter((i) => i.category === c).length;
    expect(file.items).toHaveLength(20);
    expect(byCategory('legislation')).toBe(NEWS_MIN_PER_CATEGORY);
    expect(byCategory('technical-note')).toBe(20 - NEWS_MIN_PER_CATEGORY);
    // Os atos continuam no fim, pela data (o ano do ato).
    expect(file.items.at(-1)?.category).toBe('legislation');
    // Das notas, ficam as mais novas.
    expect(file.items.find((i) => i.category === 'technical-note')?.publishedAt).toBe('2026-12-10');
  });

  it('os atos da Receita e do CGIBS não tiram os Ajustes SINIEF, que também são legislação', () => {
    const notes = Array.from({ length: 30 }, (_, i) =>
      candidate({
        title: `Nota Técnica 2026.${String(i).padStart(3, '0')}`,
        link: `https://e.org/nt${i}`,
        category: 'technical-note',
        publishedAt: '2026-11-10',
      })
    );
    const adjustments = Array.from({ length: 12 }, (_, i) =>
      candidate({
        title: `Ajuste SINIEF ${i + 1}/20`,
        link: `https://e.org/aj${i}`,
        category: 'legislation',
        publishedAt: '2020-01-01',
      })
    );
    const acts = Array.from({ length: 12 }, (_, i) =>
      candidate({
        title: `Ato Conjunto RFB/CGIBS nº ${i + 1}`,
        link: `https://e.org/ato${i}`,
        source: 'Receita Federal e CGIBS',
        category: 'legislation',
        publishedAt: '2026-12-01',
      })
    );
    const file = reconcileNews(EMPTY, [...notes, ...adjustments, ...acts], AT, 30);
    const bySource = (source: string) =>
      file.items.filter((i) => i.category === 'legislation' && i.source === source).length;
    expect(file.items).toHaveLength(30);
    expect(bySource('Receita Federal e CGIBS')).toBe(NEWS_MIN_PER_CATEGORY);
    expect(bySource(adjustments[0]!.source)).toBe(NEWS_MIN_PER_CATEGORY);
  });

  it('abaixo do limite, nada sai do feed', () => {
    const file = reconcileNews(
      EMPTY,
      [
        candidate({ title: 'A', link: 'https://e.org/a', publishedAt: '2026-01-01' }),
        candidate({
          title: 'Ajuste SINIEF 1/24',
          link: 'https://e.org/b',
          category: 'legislation',
        }),
      ],
      AT,
      5
    );
    expect(file.items).toHaveLength(2);
  });

  it('mantém o firstSeenAt de quem já estava e preenche a data quando a fonte passa a dar', () => {
    const first = reconcileNews(EMPTY, [candidate({ title: 'X', link: 'https://e.org/x' })], AT);
    const second = reconcileNews(
      first,
      [
        candidate({ title: 'X', link: 'https://e.org/x', publishedAt: '2026-12-10' }),
        candidate({ title: 'Y', link: 'https://e.org/y', publishedAt: '2026-12-11' }),
      ],
      LATER
    );
    const x = second.items.find((i) => i.title === 'X')!;
    expect(x.firstSeenAt).toBe(AT);
    expect(x.publishedAt).toBe('2026-12-10');
    expect(second.items.find((i) => i.title === 'Y')!.firstSeenAt).toBe(LATER);
  });

  it('ordena da mais recente para a mais antiga e corta no limite', () => {
    const file = reconcileNews(
      EMPTY,
      [
        candidate({ title: 'Nota Técnica 2018.001', category: 'technical-note' }),
        candidate({ title: 'Velha', publishedAt: '2026-01-01' }),
        candidate({ title: 'Nova', publishedAt: '2026-12-01' }),
      ],
      AT,
      2
    );
    expect(file.items.map((i) => i.title)).toEqual(['Nova', 'Velha']);
  });
});

describe('reconcileNews com NT salva sem o "+" no link', () => {
  it('passa a usar o link certo e guarda quando a NT apareceu', () => {
    const broken = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=tPfSKHC1jQ=';
    const fixed = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=tPfSKHC+1jQ=';
    const title = 'Nota Técnica 2025.002 v.1.60 - Publicada em 04/12/2026';
    const known = reconcileNews(
      EMPTY,
      [
        candidate({
          title,
          link: broken,
          category: 'technical-note',
          documents: [DocumentType.NFe],
        }),
      ],
      AT
    );
    const file = reconcileNews(
      known,
      [
        candidate({
          title,
          link: fixed,
          category: 'technical-note',
          documents: [DocumentType.NFe],
        }),
      ],
      LATER
    );
    expect(file.items).toHaveLength(1);
    expect(file.items[0]).toMatchObject({
      id: newsId({ title, link: fixed, source: 'x' }),
      link: fixed,
      firstSeenAt: AT,
    });
    expect(file.items[0]!.id).toContain('tPfSKHC+1jQ');
  });
});

describe('shouldRefreshNews', () => {
  const now = Date.parse(LATER);
  it('busca de novo depois do intervalo, ou com data ilegível ou no futuro', () => {
    expect(shouldRefreshNews(AT, now, 60 * 60_000)).toBe(true);
    expect(shouldRefreshNews(AT, now, 2 * 60 * 60_000)).toBe(false);
    expect(shouldRefreshNews('???', now, 60_000)).toBe(true);
    expect(shouldRefreshNews('2027-01-01T00:00:00Z', now, 60_000)).toBe(true);
  });
});
