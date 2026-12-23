import { DocumentType } from '@monitor-sefaz/catalog';
import type { CitedNoteDTO } from '@monitor-sefaz/contracts';
import { parseSvrsPublications } from '@monitor-sefaz/core';
import type { NewsSource } from './newsSources.js';

/**
 * Os avisos com que os portais adiam Notas Técnicas sem republicar o PDF ("terão suas
 * datas de implantação em produção postergadas de 16-nov PARA 14-DEZ: ..."). O leitor só
 * liga o aviso às NTs que ele cita; a data nova não é lida, porque cada aviso é escrito de
 * um jeito e o mesmo texto lista NTs adiadas, mantidas e com data por documento. O site
 * mostra o aviso com o link ao lado da data da NT.
 */

const DATE_CHANGE =
  /posterga|\badia(?:d|r|m)|prorroga|\bantecipad|altera\S*\s+(?:de|em|n?as?|da|das)\s+datas?\b/i;

/**
 * As siglas nos dois jeitos do portal ("NF-e" e "NFe"). NFAg, NFGas e NF-e ABI não são
 * documentos do monitor, mas são reconhecidas: sem isso, a NT da "NFe ABI" passaria por
 * uma da NF-e.
 */
const DOCUMENTS: readonly [RegExp, DocumentType | null][] = [
  [/^NF-?e\s+ABI$/i, null],
  [/^NFAg$/i, null],
  [/^NFGas$/i, null],
  [/^NFC-?e$/i, DocumentType.NFCe],
  [/^NFCom$/i, DocumentType.NFCom],
  [/^NF3-?e$/i, DocumentType.NF3e],
  [/^NF-?e$/i, DocumentType.NFe],
  [/^CT-?e$/i, DocumentType.CTe],
  [/^MDF-?e$/i, DocumentType.MDFe],
  [/^BP-?e$/i, DocumentType.BPe],
  [/^DC-?e$/i, DocumentType.DCe],
];
const DOC = String.raw`(?<![\p{L}\d])(?:NF-?e\s+ABI|NFAg|NFGas|NFCom|NF3-?e|NFC-?e|MDF-?e|NF-?e|CT-?e|BP-?e|DC-?e)(?![\p{L}\d])`;
const NOTE = String.raw`(?<!\d)20\d{2}[._]\d{3}(?!\d)`;
/** "v1.00", "_v1.01_RTC_ValorLiquido", "(Simples Nacional)": o que segue o número da NT. */
const TAIL = String.raw`(?:[\s_]*v\.?\s?\d[\w.]*)?(?:\s*\([^)]{0,60}\))?`;
const SEPARATOR = String.raw`(?:\s*,\s*|\s+e\s+|\s*,\s*e\s+)`;

/** "NF-e NT 2026.005", "CTe_Nota_Tecnica_2026_004": o documento antes do número. */
const BEFORE = new RegExp(
  `(${DOC.replace(String.raw`(?![\p{L}\d])`, '')})[\\s_]*(?:NTs?|Nota[\\s_]*T[ée]cnica)?[\\s_]*$`,
  'iu'
);
/** "NTs 2026.008 v1.00, 2025.002 v1.52, e 2026.007 v1.10, de NF-e/NFC-e": o documento depois. */
const AFTER = new RegExp(
  `^${TAIL}(?:${SEPARATOR}(?:NTs?\\s+)?${NOTE}${TAIL})*\\s*,?\\s*(?:todas\\s+)?d[eoa]s?\\s+` +
    `(${DOC}(?:(?:\\s*[,/]\\s*|\\s+e\\s+)(?:d[eoa]s?\\s+)?(?:e\\s+(?:d[eoa]s?\\s+)?)?${DOC})*)`,
  'iu'
);

function documentsIn(text: string): (DocumentType | null)[] {
  return [...text.matchAll(new RegExp(DOC, 'giu'))].map(
    ([name]) => DOCUMENTS.find(([pattern]) => pattern.test(name))?.[1] ?? null
  );
}

/**
 * As Notas Técnicas citadas num aviso que mexe em datas; vazio quando o texto não fala de
 * data trocada ou não cita NT. O número sem documento por perto vale para todos os
 * documentos do aviso: ligar um aviso a mais só pede uma conferência a mais, e deixar um
 * de fora mostraria uma data vencida como certa.
 */
export function citedNotes(title: string, body = ''): CitedNoteDTO[] {
  const text = `${title}\n${body}`;
  if (!DATE_CHANGE.test(text)) return [];
  const all = documentsIn(text).filter((d) => d !== null);
  const cited = new Map<string, CitedNoteDTO>();
  for (const match of text.matchAll(new RegExp(NOTE, 'g'))) {
    const before = BEFORE.exec(text.slice(Math.max(0, match.index - 40), match.index))?.[1];
    const after = AFTER.exec(text.slice(match.index + match[0].length, match.index + 400))?.[1];
    const near = before ?? after;
    const documents = near ? documentsIn(near) : all;
    const number = match[0].replace('_', '.');
    for (const document of documents) {
      if (document) cited.set(`${document}|${number}`, { document, number });
    }
  }
  return [...cited.values()];
}

/** O número de um aviso do SVRS, o mesmo na página de todos os documentos. */
export function svrsNoticeNumber(link: string | null): string | null {
  return (
    /^https:\/\/dfe-portal\.svrs\.rs\.gov\.br\/\w+\/Avisos\/(\d+)$/i.exec(link ?? '')?.[1] ?? null
  );
}

/** Aviso mais velho que isto não diz nada da versão atual de uma NT. */
const NOTICE_MAX_DAYS = 365;

/**
 * Os avisos que mexem em data de NT, da página de cada documento no SVRS. A maior parte
 * sai igual em todas (com o mesmo número, e aí entra uma vez no feed), mas o adiamento
 * de um documento só pode sair apenas na página dele. A do BP-e já é lida inteira.
 */
export function dateNoticeSources(now = new Date()): NewsSource[] {
  const since = new Date(now.getTime() - NOTICE_MAX_DAYS * 86_400_000).toISOString().slice(0, 10);
  return ['Nfe', 'Cte', 'Mdfe', 'Dce', 'Nfcom', 'Nf3e'].map((page) => {
    const url = `https://dfe-portal.svrs.rs.gov.br/${page}/Avisos`;
    return {
      name: `svrs-datas-${page.toLowerCase()}`,
      label: 'Portal DF-e do SVRS',
      category: 'news',
      url,
      parse: (html) => parseSvrsPublications(html, url),
      only: (entry) =>
        (entry.publishedAt ?? '') >= since && citedNotes(entry.title, entry.summary).length > 0,
      take: 10,
    };
  });
}
