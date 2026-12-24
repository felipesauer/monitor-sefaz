import { describe, expect, it } from 'vitest';
import { escapeXml } from '../src/lib/xml.js';
import { renderReportsFeed } from '../src/lib/reports.js';
import { renderSitemap } from '../src/lib/sitemap.js';
import { reportFixture } from './reportsFixture.js';

describe('escapeXml', () => {
  it('tira os caracteres que o XML 1.0 não aceita, para um aviso não invalidar o feed', () => {
    expect(escapeXml('Parada\u0001 <SVRS> & "BP-e"\u000B\uFFFF\tok\n')).toBe(
      'Parada &lt;SVRS&gt; &amp; &quot;BP-e&quot;\tok\n'
    );
  });

  it('vale também no feed dos relatórios e no sitemap', () => {
    const site = 'https://exemplo.com.br/a\u0001&b/';
    const feed = renderReportsFeed({ v: 1, months: [reportFixture('2026-11')] }, site);
    expect(feed).toContain('<link>https://exemplo.com.br/a&amp;b/relatorios/2026-11/</link>');
    expect(feed).not.toContain('\u0001');
    expect(renderSitemap([site], '2026-12-24')).toContain(
      '<loc>https://exemplo.com.br/a&amp;b/</loc>'
    );
  });
});
