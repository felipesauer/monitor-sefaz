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

/** O que `?uf=` e `?document=` pedem, já validado. Ausente = todos. */
export interface ServiceFilter {
  readonly uf?: string;
  readonly document?: DocumentType;
}

/**
 * Lê `?uf=` e `?document=`. Um valor que não existe, vazio inclusive, devolve a mensagem de
 * erro: ignorado, ele faria a resposta do Brasil inteiro passar pela do estado pedido.
 */
export function parseServiceFilter(params: URLSearchParams): ServiceFilter | string {
  const askedUf = params.get('uf');
  const askedDocument = params.get('document');
  const uf = askedUf === null ? undefined : findUf(askedUf);
  if (uf === null) return `uf inválida: use a sigla do estado, como MT ou SP`;
  const document = askedDocument === null ? undefined : findDocument(askedDocument);
  if (document === null) {
    return `document inválido: use ${Object.values(DocumentType).join(', ')}`;
  }
  return { ...(uf ? { uf } : {}), ...(document ? { document } : {}) };
}

/** O filtro pede alguma coisa? Sem ele, a resposta sai como está gravada, sem parse. */
export function isFiltering(filter: ServiceFilter): boolean {
  return filter.uf !== undefined || filter.document !== undefined;
}

/** O serviço (`{document}:{uf}`) está no que o filtro pede? */
export function matchesService(id: string, { uf, document }: ServiceFilter): boolean {
  const [itsDocument, itsUf] = id.split(':');
  return (uf === undefined || itsUf === uf) && (document === undefined || itsDocument === document);
}
