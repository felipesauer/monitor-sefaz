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
