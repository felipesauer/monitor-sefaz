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

/** Os valores de um filtro separados por vírgula ou repetidos, ou o primeiro que não existe. */
export function readFilterList<T>(
  values: readonly string[],
  find: (raw: string) => T | null
): readonly T[] | { readonly invalid: string } {
  const found = new Set<T>();
  for (const raw of values.flatMap((value) => value.split(','))) {
    const value = find(raw);
    if (value === null) return { invalid: raw.trim() || '(vazio)' };
    found.add(value);
  }
  return [...found];
}
