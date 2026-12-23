import { readFileSync } from 'node:fs';
import { DocumentType } from '@monitor-sefaz/catalog';
import { NOTICE_PAGES, type NoticePage } from '../src/maintenance.js';

/** Recortes reais das páginas de avisos do SVRS, os mesmos dos testes do core. */
export function noticeFixture(name: 'nfe' | 'nfce' | 'bpe' | 'cte' | 'mdfe'): string {
  return readFileSync(
    new URL(`../../../packages/core/test/fixtures/svrs-avisos/${name}.html`, import.meta.url),
    'utf8'
  );
}

export const pageOf = (document: DocumentType): NoticePage =>
  NOTICE_PAGES.find((page) => page.document === document)!;

/** Troca o texto do quadro "Janela de Manutenção" de uma página. */
export const withWindow = (html: string, text: string): string =>
  html.replace(/<div class="bg-warning.*<\/div>/, `<div>${text}</div>`);

/** A página da NF-e com um aviso só, na marcação do portal. */
export const noticePage = (title: string, body: string, day: string, number = 3100): string =>
  withWindow(
    `<article class="conteudo-lista__item"><header>
      <ul class="lista-categoria"><li><a>SVRS</a></li></ul>
      <time datetime="${day}">${day}</time>
      <h2 class="conteudo-lista__item__titulo"><a id="#${number}" href="#">${title}</a></h2>
    </header><p>${body}</p></article>${noticeFixture('nfe').split('</article>').at(-1)}`,
    'Não há manutenção prevista para o próximo Domingo'
  );
