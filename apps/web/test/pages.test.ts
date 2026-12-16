import { describe, it, expect } from 'vitest';
import {
  ALL_PAGES,
  CONTINGENCY,
  HOME,
  NEWS,
  RANKING,
  INCIDENTS,
  INTEGRATIONS,
  NFSE,
  pageFromId,
  pageFromPath,
  pageHref,
  pageId,
  pagePath,
} from '../src/lib/pages.js';

describe('páginas', () => {
  it('são a home, as abas de contingência, notícias e disponibilidade e uma por UF', () => {
    expect(ALL_PAGES).toHaveLength(34);
    expect(new Set(ALL_PAGES.map(pagePath)).size).toBe(34);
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
    expect(pagePath(NFSE)).toBe('nfse-nacional/');
    expect(pageFromPath('/nfse-nacional/', '/')).toEqual(NFSE);
    expect(pageFromId('nfse-nacional')).toEqual(NFSE);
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
