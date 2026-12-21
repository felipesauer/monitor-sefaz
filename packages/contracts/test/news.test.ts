import { describe, it, expect } from 'vitest';
import {
  actYear,
  compareNewsItems,
  isPortalFileLink,
  isTaxReform,
  wantsPdfCopy,
  newsFileSchema,
  newsSortKey,
  newsYear,
} from '../src/news.js';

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
    expect(newsSortKey({ title: 'Sem número', publishedAt: null, firstSeenAt: SEEN })).toBe(
      '2026-12-12'
    );
  });

  it('um ato antigo visto hoje vai para o ano dele, não para o topo', () => {
    expect(
      newsSortKey({ title: 'Ajuste SINIEF 01/20', publishedAt: null, firstSeenAt: SEEN })
    ).toBe('2020-12-31');
    // Do ano corrente: o dia em que a coleta viu (não pode ser depois disso).
    expect(
      newsSortKey({ title: 'Ajuste SINIEF 10/26', publishedAt: null, firstSeenAt: SEEN })
    ).toBe('2026-12-12');
    expect(
      newsSortKey({
        title: 'Ajuste SINIEF',
        link: 'https://www.confaz.fazenda.gov.br/legislacao/ajustes/2018/AJ_005_18',
        publishedAt: null,
        firstSeenAt: SEEN,
      })
    ).toBe('2018-12-31');
  });
});

describe('actYear e newsYear', () => {
  it('lê o ano do ato no título ou no link', () => {
    expect(actYear({ title: 'Ajuste SINIEF 33/19' })).toBe(2019);
    expect(actYear({ title: 'Convênio ICMS 12/2019' })).toBe(2019);
    expect(actYear({ title: 'Publicada em 07/12/2026' })).toBeNull();
    expect(actYear({ title: 'X', link: 'https://a.gov.br/ajustes/2020/x' })).toBe(2020);
    expect(actYear({ title: 'Sped' })).toBeNull();
  });

  it('dá o ano que o site pode mostrar', () => {
    expect(newsYear({ title: 'X', publishedAt: '2026-10-30' })).toBe(2026);
    expect(newsYear({ title: 'Nota Técnica 2019.001', publishedAt: null })).toBe(2019);
    expect(newsYear({ title: 'Ajuste SINIEF 01/20', publishedAt: null })).toBe(2020);
    expect(newsYear({ title: 'Sped', publishedAt: null })).toBeNull();
  });
});

describe('compareNewsItems', () => {
  it('ordena da mais recente para a mais antiga e desempata pelo título', () => {
    const items = [
      { title: 'B', publishedAt: '2026-10-01', firstSeenAt: SEEN },
      { title: 'Nota Técnica 2018.001', publishedAt: null, firstSeenAt: SEEN },
      { title: 'Ajuste SINIEF 05/18', publishedAt: null, firstSeenAt: SEEN },
      { title: 'A', publishedAt: '2026-10-01', firstSeenAt: SEEN },
      { title: 'C', publishedAt: '2026-12-01', firstSeenAt: SEEN },
    ];
    expect(items.sort(compareNewsItems).map((i) => i.title)).toEqual([
      'C',
      'A',
      'B',
      'Ajuste SINIEF 05/18',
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

describe('isPortalFileLink', () => {
  it('reconhece os arquivos dos portais, não as páginas nem outros sites', () => {
    expect(
      isPortalFileLink('https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=a')
    ).toBe(true);
    expect(
      isPortalFileLink('https://dfe-portal.svrs.rs.gov.br/Nfcom/DownloadArquivoEstatico/?id=1')
    ).toBe(true);
    expect(isPortalFileLink('https://www.cte.fazenda.gov.br/portal/arquivos/nt.pdf')).toBe(true);
    expect(
      isPortalFileLink('https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipo=1')
    ).toBe(false);
    expect(isPortalFileLink('https://www.confaz.fazenda.gov.br/legislacao/a.pdf')).toBe(false);
    expect(isPortalFileLink('javascript:alert(1)')).toBe(false);
    expect(isPortalFileLink(null)).toBe(false);
  });
});

describe('wantsPdfCopy e pdfCopy', () => {
  it('a coleta copia só os arquivos do Portal da NF-e', () => {
    expect(
      wantsPdfCopy('https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=a')
    ).toBe(true);
    expect(
      wantsPdfCopy('https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=a')
    ).toBe(false);
    expect(wantsPdfCopy('https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx')).toBe(false);
    expect(wantsPdfCopy(null)).toBe(false);
  });

  it('o nome da cópia não pode sair da pasta data/pdf', () => {
    const base = { updatedAt: SEEN, items: [] };
    const item = {
      id: 'x',
      title: 'NT',
      link: null,
      source: 'Portal da NF-e',
      category: 'technical-note',
      documents: [],
      publishedAt: null,
      firstSeenAt: SEEN,
    };
    expect(
      newsFileSchema.safeParse({ ...base, items: [{ ...item, pdfCopy: 'ab12.pdf' }] }).success
    ).toBe(true);
    expect(
      newsFileSchema.safeParse({ ...base, items: [{ ...item, pdfCopy: '../x.pdf' }] }).success
    ).toBe(false);
    expect(newsFileSchema.safeParse({ ...base, items: [item] }).success).toBe(true);
  });
});

describe('isTaxReform', () => {
  it('reconhece as siglas em maiúsculas e as expressões da reforma', () => {
    expect(isTaxReform('Nota_Técnica_2025_002 - RTC_v2.00')).toBe(true);
    expect(isTaxReform('grupo de IBS e CBS')).toBe(true);
    expect(isTaxReform('Reforma Tributária do consumo')).toBe(true);
  });

  it('não confunde a sigla em minúsculas, como num endereço', () => {
    expect(isTaxReform('grupo de ibs')).toBe(false);
    expect(isTaxReform('https://www.gov.br/a/rtc-x')).toBe(false);
  });
});
