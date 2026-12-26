import { DocumentType } from '@monitor-sefaz/catalog';
import { findDocument, findUf, readFilterList } from '@monitor-sefaz/contracts';

export { findDocument, findUf };

/** O que `?uf=` e `?document=` pedem, já validado. Lista vazia = todos. */
export interface ServiceFilter {
  readonly ufs: readonly string[];
  readonly documents: readonly DocumentType[];
}

/**
 * Lê `?uf=` e `?document=`, com um valor ou vários. Um valor que não existe, vazio inclusive,
 * devolve a mensagem de erro, mesmo no meio de uma lista: ignorado, ele faria a resposta de
 * outros estados, ou do Brasil inteiro, passar pela do que foi pedido.
 */
export function parseServiceFilter(params: URLSearchParams): ServiceFilter | string {
  const ufs = readFilterList(params.getAll('uf'), findUf);
  if ('invalid' in ufs) {
    return `uf inválida: ${ufs.invalid}. Use a sigla do estado, como MT, ou várias: SP,MG`;
  }
  const documents = readFilterList(params.getAll('document'), findDocument);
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
