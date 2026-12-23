import type { UF } from '@monitor-sefaz/catalog';
import { AGENDA, BPE, NEWS, NFSE, pagePath } from './pages.js';

/**
 * Os endereços dos RSS, sem o código que os monta: o cabeçalho de toda página os
 * usa, e quem monta é só o pré-render (`feed.ts` e `topicFeeds.ts`).
 */

/** Caminho do feed, relativo à raiz do site: "feed.xml" ou "sefaz-sp/feed.xml". */
export function feedPath(uf?: UF): string {
  return uf ? `${pagePath({ kind: 'uf', uf })}feed.xml` : 'feed.xml';
}

/** Caminho do RSS só da NFS-e Nacional: "nfse-nacional/feed.xml". */
export const NFSE_FEED_PATH = `${pagePath(NFSE)}feed.xml`;
const bpe = pagePath(BPE);

/** O calendário da agenda, para assinar no Google Agenda, no Outlook ou no iPhone. */
export const AGENDA_CALENDAR_PATH = `${pagePath(AGENDA)}agenda.ics`;

/**
 * Os RSS por assunto, para quem quer receber só uma parte num canal do Slack ou
 * num leitor. O seletor de alertas (`alerts.ts`) oferece estes endereços.
 */
export const TOPIC_FEEDS = {
  bpe: { path: `${bpe}feed.xml`, title: 'Monitor SEFAZ: tudo do BP-e' },
  bpeIncidents: { path: `${bpe}falhas.xml`, title: 'Monitor SEFAZ: falhas do BP-e' },
  bpeProduction: {
    path: `${bpe}producao.xml`,
    title: 'Monitor SEFAZ: BP-e, entrada em produção',
  },
  bpeTaxReform: { path: `${bpe}reforma.xml`, title: 'Monitor SEFAZ: BP-e e reforma tributária' },
  bpePublications: {
    path: `${bpe}publicacoes.xml`,
    title: 'Monitor SEFAZ: Notas Técnicas e avisos do BP-e',
  },
  agenda: {
    path: `${pagePath(AGENDA)}feed.xml`,
    title: 'Monitor SEFAZ: agenda de mudanças de todos os documentos',
  },
  technicalNotes: {
    path: `${pagePath(NEWS)}notas-tecnicas.xml`,
    title: 'Monitor SEFAZ: Notas Técnicas de todos os documentos',
  },
  classTrib: {
    path: `${pagePath(NEWS)}cclasstrib.xml`,
    title: 'Monitor SEFAZ: mudanças na tabela cClassTrib do IBS e da CBS',
  },
} as const;
