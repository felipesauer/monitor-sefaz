/**
 * A mediana: o valor do meio, ou a média dos dois do meio quando a quantidade é par. Sem
 * valores, `null`. Não arredonda: quem mostra em ms inteiros arredonda o resultado.
 */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A mediana em ms inteiros, para os tempos de resposta. */
export function medianMs(values: readonly number[]): number | null {
  const value = median(values);
  return value === null ? null : Math.round(value);
}
