import { describe, it, expect } from 'vitest';
import {
  ALL_PAGES,
  CONTINGENCY,
  HOME,
  NEWS,
  RANKING,
  INCIDENT,
  INCIDENTS,
  INTEGRATIONS,
  AGENDA,
  BPE,
  NFSE,
  REPORTS,
  reportPage,
  authorizerPage,
  pageFromKnownPath,
  pageFromId,
  pageFromPath,
  pageHref,
  pageId,
  pagePath,
} from '../src/lib/pages.js';

describe('páginas', () => {
  it('são a home, as abas de contingência, notícias e disponibilidade e uma por UF', () => {
    expect(ALL_PAGES).toHaveLength(40);
    expect(new Set(ALL_PAGES.map(pagePath)).size).toBe(40);
  });

  it('dá às abas caminhos em português', () => {
    expect(pagePath(CONTINGENCY)).toBe('contingencia/');
    expect(pagePath(NEWS)).toBe('noticias/');
    expect(pagePath(RANKING)).toBe('disponibilidade/');
    expect(pageFromPath('/disponibilidade/', '/')).toEqual(RANKING);
    expect(pagePath(INCIDENTS)).toBe('ocorrencias/');
    expect(pageFromPath('/ocorrencias/', '/')).toEqual(INCIDENTS);
    expect(pageHref(NEWS)).toBe('/noticias/');
    expect(pageFromPath('/monitor-sefaz/contingencia/', '/monitor-sefaz/')).toEqual(CONTINGENCY);
    expect(pageFromPath('/noticias/index.html', '/')).toEqual(NEWS);
    expect(pagePath(INTEGRATIONS)).toBe('integracoes/');
    expect(pageFromPath('/integracoes/', '/')).toEqual(INTEGRATIONS);
    expect(pagePath(BPE)).toBe('bpe/');
    expect(pageFromPath('/bpe/', '/')).toEqual(BPE);
    expect(pagePath(AGENDA)).toBe('agenda/');
    expect(pageFromPath('/agenda/', '/')).toEqual(AGENDA);
    expect(pagePath(NFSE)).toBe('nfse-nacional/');
    expect(pageFromPath('/nfse-nacional/', '/')).toEqual(NFSE);
    expect(pageFromId('nfse-nacional')).toEqual(NFSE);
    expect(pagePath(REPORTS)).toBe('relatorios/');
    expect(pageFromPath('/relatorios/', '/')).toEqual(REPORTS);
  });

  it('dá a cada mês de relatório uma página fixa fora da lista das abas', () => {
    const november = reportPage('2026-11');
    expect(pagePath(november)).toBe('relatorios/2026-11/');
    expect(pageId(november)).toBe('relatorio-2026-11');
    expect(pageFromId('relatorio-2026-11')).toEqual(november);
    expect(pageFromPath('/monitor-sefaz/relatorios/2026-11/', '/monitor-sefaz/')).toEqual(november);
    expect(pageFromPath('/relatorios/2026-11/index.html', '/')).toEqual(november);
    expect(pageFromPath('/relatorios/2026-13/', '/')).not.toEqual(reportPage('2026-13'));
    expect(pageFromId('relatorio-2026-1')).toBeNull();
    expect(ALL_PAGES).not.toContainEqual(november);
  });

  it('dá ao registro de ocorrência uma página só, fora da lista das abas', () => {
    expect(pagePath(INCIDENT)).toBe('ocorrencia/');
    expect(pageFromId(pageId(INCIDENT))).toEqual(INCIDENT);
    expect(pageFromKnownPath('/monitor-sefaz/ocorrencia/', '/monitor-sefaz/')).toEqual(INCIDENT);
    expect(pageFromPath('/ocorrencia/', '/')).toEqual(INCIDENT);
    expect(ALL_PAGES).not.toContainEqual(INCIDENT);
  });

  it('dá a cada ambiente virtual uma página com a sigla', () => {
    const svrs = authorizerPage('SVRS');
    expect(pagePath(svrs)).toBe('svrs/');
    expect(pageId(svrs)).toBe('svrs');
    expect(pageFromId('svan')).toEqual(authorizerPage('SVAN'));
    expect(pageFromPath('/monitor-sefaz/svsp/', '/monitor-sefaz/')).toEqual(authorizerPage('SVSP'));
    expect(pageFromKnownPath('/svrs/index.html', '/')).toEqual(svrs);
    expect(pageFromId('SVRS')).toBeNull();
    expect(pageFromId('svcan')).toBeNull();
    expect(ALL_PAGES).toContainEqual(svrs);
  });

  it('usa URLs limpas no formato /sefaz-uf/', () => {
    expect(pagePath(HOME)).toBe('');
    expect(pagePath({ kind: 'uf', uf: 'SP' })).toBe('sefaz-sp/');
    expect(pageHref({ kind: 'uf', uf: 'MG' })).toBe('/sefaz-mg/');
  });

  it('ida e volta pelo data-page do HTML pré-renderizado', () => {
    for (const page of ALL_PAGES) {
      expect(pageFromId(pageId(page))).toEqual(page);
    }
    expect(pageFromId('sefaz-xx')).toBeNull();
    expect(pageFromId('')).toBeNull();
  });

  it('resolve a página pelo caminho, com ou sem base e barra final', () => {
    expect(pageFromPath('/monitor-sefaz/sefaz-rs/', '/monitor-sefaz/')).toEqual({
      kind: 'uf',
      uf: 'RS',
    });
    expect(pageFromPath('/sefaz-rs', '/')).toEqual({ kind: 'uf', uf: 'RS' });
    expect(pageFromPath('/sefaz-rs/index.html', '/')).toEqual({ kind: 'uf', uf: 'RS' });
    expect(pageFromPath('/monitor-sefaz/', '/monitor-sefaz/')).toEqual(HOME);
    expect(pageFromPath('/sefaz-xx/', '/')).toEqual(HOME);
  });
});
