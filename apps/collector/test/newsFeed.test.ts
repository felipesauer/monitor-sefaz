import { describe, it, expect } from 'vitest';
import { decodeEntities, feedDate, parseFeed } from '../src/newsFeed.js';

// RSS 1.0 (RDF), o formato do `/RSS` dos sites do gov.br (Plone).
const RDF = `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns="http://purl.org/rss/1.0/">
  <channel rdf:about="https://www.gov.br/receitafederal/pt-br/assuntos/noticias">
    <title>Notícias</title>
    <link>https://www.gov.br/receitafederal/pt-br/assuntos/noticias</link>
  </channel>
  <item rdf:about="https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/liberadas-apis-cbs">
    <title>Liberadas novas APIs para Apuração de CBS</title>
    <link>https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/liberadas-apis-cbs</link>
    <description>Novas APIs da &lt;b&gt;CBS&lt;/b&gt; &amp; do IBS.</description>
    <dc:date>2026-12-11T18:30:00-03:00</dc:date>
  </item>
  <item rdf:about="https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/sem-link">
    <title>Item só com rdf:about</title>
    <dc:date>2026-12-10T10:00:00-03:00</dc:date>
  </item>
</rdf:RDF>`;

const RSS2 = `<rss version="2.0"><channel><title>Blog</title>
  <item>
    <title><![CDATA[Nota Técnica 2026.002 &#8211; NF-e]]></title>
    <link>https://exemplo.org/nt-2026-002/</link>
    <pubDate>Fri, 12 Dec 2026 01:30:00 +0000</pubDate>
    <description><![CDATA[<p>Resumo com <a href="#">link</a></p>]]></description>
  </item>
  <item><title></title><link>https://exemplo.org/sem-titulo</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title>
  <entry>
    <title type="html">Informe &amp;amp; aviso</title>
    <link rel="replies" href="https://exemplo.org/comentarios"/>
    <link rel="alternate" type="text/html" href="https://exemplo.org/informe"/>
    <updated>2026-11-30T12:00:00Z</updated>
    <summary>Texto</summary>
  </entry>
</feed>`;

describe('parseFeed', () => {
  it('lê o RSS 1.0 do gov.br, com o rdf:about como link de reserva', () => {
    const entries = parseFeed(RDF);
    expect(entries).toEqual([
      {
        title: 'Liberadas novas APIs para Apuração de CBS',
        link: 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/liberadas-apis-cbs',
        publishedAt: '2026-12-11',
        summary: 'Novas APIs da CBS & do IBS.',
      },
      {
        title: 'Item só com rdf:about',
        link: 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/sem-link',
        publishedAt: '2026-12-10',
        summary: '',
      },
    ]);
  });

  it('lê o RSS 2.0 com CDATA e descarta item sem título', () => {
    const entries = parseFeed(RSS2);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      title: 'Nota Técnica 2026.002 – NF-e',
      link: 'https://exemplo.org/nt-2026-002/',
      // 01:30 UTC do dia 12 ainda é dia 11 em Brasília.
      publishedAt: '2026-12-11',
      summary: 'Resumo com link',
    });
  });

  it('lê o Atom, preferindo o link alternate', () => {
    expect(parseFeed(ATOM)).toEqual([
      {
        title: 'Informe & aviso',
        link: 'https://exemplo.org/informe',
        publishedAt: '2026-11-30',
        summary: 'Texto',
      },
    ]);
  });

  it('devolve vazio para o que não é feed', () => {
    expect(parseFeed('<html><body>Fora do ar</body></html>')).toEqual([]);
  });
});

describe('feedDate', () => {
  it('aceita data pura, ISO e RFC 822, e recusa lixo', () => {
    expect(feedDate('2026-12-01')).toBe('2026-12-01');
    expect(feedDate('2026-12-01T10:00:00Z')).toBe('2026-12-01');
    expect(feedDate('Mon, 01 Dec 2026 15:00:00 GMT')).toBe('2026-12-01');
    expect(feedDate('ontem')).toBeNull();
    expect(feedDate(null)).toBeNull();
  });
});

describe('decodeEntities', () => {
  it('decodifica entidades nomeadas e numéricas e mantém as desconhecidas', () => {
    expect(decodeEntities('a &amp; b &#233; &#xE7; &foo;')).toBe('a & b é ç &foo;');
  });

  it('decodifica as letras do português escritas por nome, respeitando a caixa', () => {
    expect(decodeEntities('Comit&ecirc; &Eacute; a&ccedil;&atilde;o 1&ordm; &AMP;')).toBe(
      'Comitê É ação 1º &'
    );
  });
});
