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

/** Os filtros das APIs, com os outros nomes que alguém tentaria no lugar do certo. */
const FILTER_ALIASES = {
  uf: ['ufs', 'estado', 'estados', 'state', 'states'],
  document: ['documents', 'doc', 'docs', 'documento', 'documentos'],
  period: ['periodo', 'período'],
  days: ['day', 'dia', 'dias'],
  month: ['months', 'mes', 'mês', 'meses'],
  env: ['environment', 'ambiente'],
} as const;
export type FilterName = keyof typeof FILTER_ALIASES;

function filterNameOf(param: string): FilterName | null {
  const name = param.trim().toLowerCase();
  for (const [filter, aliases] of Object.entries(FILTER_ALIASES)) {
    if (name === filter || (aliases as readonly string[]).includes(name)) {
      return filter as FilterName;
    }
  }
  return null;
}

/**
 * O primeiro filtro escrito com outro nome (`?doc=`), ou que a rota não tem (`/summary?uf=`),
 * e o que dizer dele; `null` se não há nenhum. Ignorado, ele faria a resposta sem filtro passar
 * pela do que foi pedido. O que não se parece com filtro (`?t=123`, contra o cache) não conta.
 */
export function findUnusedFilter(
  params: Iterable<string>,
  accepted: readonly FilterName[]
): { readonly param: string; readonly message: string } | null {
  for (const param of params) {
    const filter = filterNameOf(param);
    if (filter === null || (filter === param && accepted.includes(filter))) continue;
    const message = accepted.includes(filter)
      ? `o nome do filtro é ${filter}, e não ${param}`
      : `esta rota não tem o filtro ${filter}: ${
          accepted.length ? `use ${accepted.join(', ')}` : 'ela não aceita nenhum'
        }`;
    return { param, message };
  }
  return null;
}
