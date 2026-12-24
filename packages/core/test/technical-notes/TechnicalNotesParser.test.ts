import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  cleanHref,
  parseSvrsTechnicalNotes,
  parseTechnicalNotes,
  publishedAtFromTitle,
} from '../../src/technical-notes/TechnicalNotesParser.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(
  join(here, '..', 'fixtures', 'technical-notes', 'lista.html'),
  'latin1'
);

describe('parseTechnicalNotes', () => {
  it('extrai TODAS as notas da lista (não só a primeira)', () => {
    const notes = parseTechnicalNotes(fixture);
    expect(notes).toHaveLength(3);
    expect(notes.map((n) => n.title)).toEqual([
      'Nota Técnica 2024.001 - Novo layout NFe',
      'Nota Técnica 2023.004 - Ajustes de validação',
      'Nota Técnica 2023.003 - Eventos',
    ]);
  });

  it('persiste o link, absolutizando href relativo do portal', () => {
    const notes = parseTechnicalNotes(fixture);
    expect(notes[0]!.link).toBe(
      'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=abc123='
    );
    // href já absoluto é mantido
    expect(notes[2]!.link).toBe(
      'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=ghi789='
    );
  });

  it('página sem notas devolve lista vazia', () => {
    expect(parseTechnicalNotes('<html><body><p>nada aqui</p></body></html>')).toEqual([]);
  });

  it('deduplica títulos+link repetidos na mesma página', () => {
    const dup = `<div>
      <a href="x.aspx"><span class="tituloConteudo">NT Repetida</span></a>
      <a href="x.aspx"><span class="tituloConteudo">NT Repetida</span></a>
    </div>`;
    expect(parseTechnicalNotes(dup)).toHaveLength(1);
  });
});

const cteFixture = readFileSync(
  join(here, '..', 'fixtures', 'technical-notes', 'cte-portal.html'),
  'utf8'
);
const mdfeFixture = readFileSync(
  join(here, '..', 'fixtures', 'technical-notes', 'svrs-mdfe.html'),
  'utf8'
);
const dceFixture = readFileSync(
  join(here, '..', 'fixtures', 'technical-notes', 'svrs-dce.html'),
  'utf8'
);

describe('publishedAtFromTitle', () => {
  it('lê as formas que os portais usam', () => {
    expect(publishedAtFromTitle('Nota Técnica 2026.010 v.1.10 - Publicada em 07/12/2026')).toBe(
      '2026-12-07'
    );
    expect(publishedAtFromTitle('NT 2015.002 v.1.01 (Publicado em 26/08/2020)')).toBe('2020-08-26');
    expect(publishedAtFromTitle('NT 2016.001 (Atualizado em 24/11/2016)')).toBe('2016-11-24');
    expect(publishedAtFromTitle('DFe - NT 2024.001 - IBS/CBS - Publicada em 01/08/24')).toBe(
      '2024-08-01'
    );
  });

  it('sem data no título devolve null', () => {
    expect(publishedAtFromTitle('Nota Técnica 2012.003')).toBeNull();
    expect(publishedAtFromTitle('Publicada em 40/13/2026')).toBeNull();
  });
});

describe('parseTechnicalNotes no portal do CT-e', () => {
  it('extrai as notas com link absoluto no portal do CT-e e a data do título', () => {
    const notes = parseTechnicalNotes(cteFixture, 'https://www.cte.fazenda.gov.br/portal/');
    expect(notes.length).toBeGreaterThan(100);
    const first = notes[0]!;
    expect(first.title).toBe('Nota Técnica BP-e 2026.006 v1.00 - Publicada em 07/12/2026');
    expect(first.link).toBe(
      'https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=41lDzlbw3co='
    );
    expect(first.publishedAt).toBe('2026-12-07');
  });

  it('devolve o "+" que o portal escreve como espaço no código do arquivo', () => {
    const notes = parseTechnicalNotes(cteFixture, 'https://www.cte.fazenda.gov.br/portal/');
    const links = notes.map((n) => n.link ?? '');
    expect(links).toContain(
      'https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=Fa+ynqmiRww='
    );
    expect(links).toContain(
      'https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=S8+Hzz5L3/I='
    );
    // Todo código de arquivo sai com o tamanho de um base64 inteiro.
    const codes = links
      .map((link) => /[?&]conteudo=([^&]+)/.exec(link)?.[1])
      .filter((code): code is string => Boolean(code));
    expect(codes.length).toBeGreaterThan(100);
    expect(codes.filter((code) => code.length % 4 !== 0)).toEqual([]);
  });
});

describe('cleanHref', () => {
  it('troca por "+" o espaço que encurtaria o código em base64', () => {
    expect(cleanHref('exibirArquivo.aspx?conteudo=tPfSKHC 1jQ=')).toBe(
      'exibirArquivo.aspx?conteudo=tPfSKHC+1jQ='
    );
    expect(cleanHref('exibirArquivo.aspx?conteudo=9hgG cH8 gA=')).toBe(
      'exibirArquivo.aspx?conteudo=9hgG+cH8+gA='
    );
  });

  it('tira a quebra de linha do HTML sem inventar "+"', () => {
    expect(cleanHref('  exibirArquivo.aspx?conteudo=\n   YtdheW9Fohk=  ')).toBe(
      'exibirArquivo.aspx?conteudo=YtdheW9Fohk='
    );
    expect(cleanHref('lista aspx?a=1&b= 2')).toBe('listaaspx?a=1&b=2');
  });

  it('mantém o "+" que já veio no link', () => {
    expect(cleanHref('listaSubMenu.aspx?Id=tW+YMyk/50s=')).toBe(
      'listaSubMenu.aspx?Id=tW+YMyk/50s='
    );
  });
});

describe('parseSvrsTechnicalNotes', () => {
  it('extrai só as NTs da página de documentos do MDF-e, com data e link de download', () => {
    const notes = parseSvrsTechnicalNotes(mdfeFixture);
    expect(notes.map((n) => n.title)).toEqual([
      'NT 2015.002 - Distribuição aos Atores (v1.00b)',
      'Nota Técnica 2026.001',
      'Nota Técnica 2022.002 v1.02 - PAA',
      'Nota Técnica 2025.001 v1.03',
      'Nota Técnica DFe Conjunta - CNPJ Alfanumérico v1.00',
      'Nota Técnica 2024.002 v1.01',
      'Nota Técnica 2024.001 v1.02',
      'Nota Técnica 2023.002 - Integração com InfraSA',
      'Nota Técnica 2023.001',
      'Nota Técnica 2015.002 - WS Distribuição Interessados - 1.03',
      'Nota Técnica 2022.001 v1.00',
      'Nota Técnica 2020.002 NFF (Versão 1.05)',
      'Nota Técnica 2021.001 [v1.02]',
      'Nota Técnica 2021.002 (V1.03)',
      'Nota Técnica 2020.001 - MDF-e Integrado (v 1.04)',
    ]);
    const nt = notes.find((n) => n.title === 'Nota Técnica 2025.001 v1.03')!;
    expect(nt.publishedAt).toBe('2025-08-21');
    expect(nt.link).toBe(
      'https://dfe-portal.svrs.rs.gov.br/MDFE/DownloadArquivoEstatico/?sistema=MDFE&tipoArquivo=3&nomeArquivo=MDFe_Nota_Tecnica_2025_001_1.03.pdf'
    );
  });

  it('na página do DC-e, lê também a NT de título abreviado, e não o pacote de schemas dela', () => {
    const notes = parseSvrsTechnicalNotes(dceFixture);
    expect(notes.map((n) => [n.title, n.publishedAt])).toEqual([
      ['NT 2024.001 v1.40', '2026-12-02'],
      ['Nota Técnica DFe Conjunta - CNPJ Alfanumérico v1.00', expect.any(String)],
    ]);
  });

  it('ignora itens que não são NT (manuais, esquemas)', () => {
    const html = `<article class="conteudo-lista__item"><header>
      <time datetime=" 01/02/2026">01/02/2026</time>
      <h2 class="conteudo-lista__item__titulo"><a href="#">Manual de Orientação v3.00</a></h2>
      </header></article>`;
    expect(parseSvrsTechnicalNotes(html)).toEqual([]);
  });
});
