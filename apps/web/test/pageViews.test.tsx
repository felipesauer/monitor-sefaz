import { describe, expect, it } from 'vitest';
import { loadPageView } from '../src/pageViews.js';
import { pagePreloads } from '../src/entry-server.js';

describe('loadPageView', () => {
  it('carrega o componente de cada tipo de página', async () => {
    for (const kind of ['home', 'contingency', 'news', 'ranking', 'incidents'] as const) {
      expect(typeof (await loadPageView({ kind }))).toBe('function');
    }
    expect(typeof (await loadPageView({ kind: 'uf', uf: 'SP' }))).toBe('function');
  });
});

describe('pagePreloads', () => {
  it('lista o módulo da página depois das dependências, sem repetir', () => {
    const manifest = {
      'index.html': { file: 'assets/index.js' },
      'src/pages/UfPage.tsx': { file: 'assets/UfPage.js', imports: ['_shared.js', 'index.html'] },
      '_shared.js': { file: 'assets/shared.js', imports: ['index.html'] },
    };
    expect(pagePreloads(manifest, { kind: 'uf', uf: 'SP' })).toEqual([
      'assets/index.js',
      'assets/shared.js',
      'assets/UfPage.js',
    ]);
    expect(pagePreloads(undefined, { kind: 'home' })).toEqual([]);
  });
});
