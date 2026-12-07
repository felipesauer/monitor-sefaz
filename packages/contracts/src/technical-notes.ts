import type { TechnicalNoteDTO } from './schemas.js';

/**
 * Chave para ordenar Notas Técnicas da mais recente para a mais antiga
 * (ordem decrescente de string). Na falta da data de publicação, usa o ano do
 * número da NT ("Nota Técnica 2018.001" → 2018), que as listas antigas do CT-e
 * trazem sem data; só sem nenhum dos dois cai no dia em que o monitor viu a NT.
 * Sem o ano, as NTs antigas sem data, vistas pela primeira vez hoje, iriam para o
 * topo.
 */
export function technicalNoteSortKey(
  note: Pick<TechnicalNoteDTO, 'title' | 'publishedAt' | 'firstSeenAt'>
): string {
  if (note.publishedAt) return note.publishedAt;
  const year = /\b((?:19|20)\d{2})\.\d{3}\b/.exec(note.title)?.[1];
  if (year) return `${year}-01-01`;
  return note.firstSeenAt.slice(0, 10);
}

/** Compara duas NTs para `sort`: a mais recente primeiro. */
export function compareTechnicalNotes(
  a: Pick<TechnicalNoteDTO, 'title' | 'publishedAt' | 'firstSeenAt'>,
  b: Pick<TechnicalNoteDTO, 'title' | 'publishedAt' | 'firstSeenAt'>
): number {
  return technicalNoteSortKey(b).localeCompare(technicalNoteSortKey(a));
}
