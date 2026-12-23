import type { NewsItemDTO } from './news.js';
import { newsSortKey } from './news-item.js';

/**
 * Qual Nota Técnica cada publicação do feed é, e qual versão dela é a atual. A coleta
 * usa para decidir que PDF ler, e o site, para não mostrar a data de uma versão trocada.
 */

/**
 * Até que idade a coleta lê a tabela de datas de uma NT (o BP-e é lido sempre). A versão
 * que não muda há mais tempo que isso já entrou em produção.
 */
export const NOTE_DATES_MAX_AGE_MS = 2 * 365 * 24 * 60 * 60 * 1000;

/** "2026.006" de "Nota Técnica 2026.006" ou "NT_2026_006"; `null` quando o título não traz. */
export function noteNumber(title: string): string | null {
  const m = /(?<!\d)(20\d{2})[._](\d{3})(?!\d)/.exec(title);
  return m ? `${m[1]}.${m[2]}` : null;
}

/** "_v1.14a -" → "1.14a"; "v.1.4" → "1.40"; sem versão no título, "". */
export function noteVersion(title: string): string {
  const m = /v(?:ers[ãa]o)?\.?\s?(\d+)\.(\d{1,2})(?!\d)\s?([a-z]?)(?![\p{L}\d])/iu.exec(title);
  return m ? `${m[1]}.${m[2]!.padEnd(2, '0')}${m[3]}` : '';
}

/**
 * O que identifica a mesma NT entre versões: o documento e o número. O número se repete
 * entre os documentos (há uma NT 2026.004 em cada um). Sem número ("Nota Técnica DFe
 * Conjunta - CNPJ Alfanumérico v1.00"), vale o título sem a versão e sem a data.
 */
export function noteKey(item: Pick<NewsItemDTO, 'title' | 'documents'>): string {
  const name =
    noteNumber(item.title) ??
    item.title
      .toLowerCase()
      .replace(/v(?:ers[ãa]o)?\.?\s?\d+\.\d+.*$/, '')
      .replace(/[^\p{L}\d]+/gu, ' ')
      .trim();
  return `${item.documents[0] ?? ''}|${name}`;
}

/**
 * Os portais também listam o pacote de schemas com "Nota Técnica" no título: mesmo número
 * e mesma versão da NT, mas sem a tabela de datas.
 */
export function isSchemaPackage(item: Pick<NewsItemDTO, 'link'>): boolean {
  return /\.(?:zip|rar|7z|xsd)$/i.test(item.link ?? '');
}

/** Só as Notas Técnicas, cada uma na publicação da versão mais nova, na ordem recebida. */
export function latestNotes(items: readonly NewsItemDTO[]): NewsItemDTO[] {
  const latest = new Map<string, NewsItemDTO>();
  for (const item of items) {
    if (item.category !== 'technical-note' || isSchemaPackage(item)) continue;
    const key = noteKey(item);
    const known = latest.get(key);
    if (known && !isNewer(item, known)) continue;
    latest.set(key, item);
  }
  const kept = new Set(latest.values());
  return items.filter((item) => kept.has(item));
}

/** Pela versão do título; quando um deles não a traz, ou é a mesma, pela publicação. */
function isNewer(a: NewsItemDTO, b: NewsItemDTO): boolean {
  const [va, vb] = [noteVersion(a.title), noteVersion(b.title)];
  const order = va && vb ? va.localeCompare(vb, 'en', { numeric: true }) : 0;
  return order === 0 ? newsSortKey(a) > newsSortKey(b) : order > 0;
}
