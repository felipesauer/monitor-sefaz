import { ALL_UFS, DocumentType } from '@monitor-sefaz/catalog';

/** A sigla de uma UF escrita em qualquer caixa, ou `null` se ela não existe. */
export function findUf(raw: string): string | null {
  const uf = raw.trim().toUpperCase();
  return (ALL_UFS as readonly string[]).includes(uf) ? uf : null;
}

/** O documento escrito em qualquer caixa, com ou sem hífen (`nf-e`), ou `null`. */
export function findDocument(raw: string): DocumentType | null {
  const name = raw.trim().replace(/-/g, '').toLowerCase();
  return Object.values(DocumentType).find((d) => d.toLowerCase() === name) ?? null;
}

/** O que `?uf=` e `?document=` pedem, já validado. Lista vazia = todos. */
export interface ServiceFilter {
  readonly ufs: readonly string[];
  readonly documents: readonly DocumentType[];
}

/** Os valores de um filtro (`uf=SP,MG` ou `uf=SP&uf=MG`), ou o primeiro que não existe. */
function readList<T>(
  params: URLSearchParams,
  name: string,
  find: (raw: string) => T | null
): readonly T[] | { readonly invalid: string } {
  const found = new Set<T>();
  for (const raw of params.getAll(name).flatMap((value) => value.split(','))) {
    const value = find(raw);
    if (value === null) return { invalid: raw.trim() || '(vazio)' };
    found.add(value);
  }
  return [...found];
}

/**
 * Lê `?uf=` e `?document=`, com um valor ou vários. Um valor que não existe, vazio inclusive,
 * devolve a mensagem de erro, mesmo no meio de uma lista: ignorado, ele faria a resposta de
 * outros estados, ou do Brasil inteiro, passar pela do que foi pedido.
 */
export function parseServiceFilter(params: URLSearchParams): ServiceFilter | string {
  const ufs = readList(params, 'uf', findUf);
  if ('invalid' in ufs) {
    return `uf inválida: ${ufs.invalid}. Use a sigla do estado, como MT, ou várias: SP,MG`;
  }
  const documents = readList(params, 'document', findDocument);
  if ('invalid' in documents) {
    return `document inválido: ${documents.invalid}. Use ${Object.values(DocumentType).join(', ')}`;
  }
  return { ufs, documents };
}

/** O filtro pede alguma coisa? Sem ele, a resposta sai como está gravada, sem parse. */
export function isFiltering({ ufs, documents }: ServiceFilter): boolean {
  return ufs.length > 0 || documents.length > 0;
}

/** O serviço (`{document}:{uf}`) está no que o filtro pede? */
export function matchesService(id: string, { ufs, documents }: ServiceFilter): boolean {
  const [document = '', uf = ''] = id.split(':');
  return (
    (ufs.length === 0 || ufs.includes(uf)) &&
    (documents.length === 0 || (documents as readonly string[]).includes(document))
  );
}
