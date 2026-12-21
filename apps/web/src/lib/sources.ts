import type { StatusSourceValue } from '@monitor-sefaz/contracts';

/**
 * As fontes de status em um lugar só: o rótulo de interface e a precedência. A
 * lista vem do contrato (`STATUS_SOURCES`): fonte nova lá sem rótulo aqui não
 * compila, e as telas que mostram ou ordenam fontes a herdam.
 */

/** De onde veio a medição, em texto de interface. */
export const SOURCE_LABEL: Readonly<Record<string, string>> = {
  svrs: 'portal do SVRS',
  availability: 'portal da Receita',
  integranotas: 'IntegraNotas',
  sefapr: 'Monitor Nacional DF-e (SEFA-PR)',
  sefazms: 'página da SEFAZ-MS',
} satisfies Record<StatusSourceValue, string>;

/** Precedência entre as fontes oficiais, a mesma do consenso da coleta. */
const SOURCE_PRECEDENCE: readonly string[] = ['svrs', 'availability'];

/** Posição da fonte na precedência; a que não está na lista vem por último. */
export function sourceRank(source: string): number {
  const position = SOURCE_PRECEDENCE.indexOf(source);
  return position === -1 ? SOURCE_PRECEDENCE.length : position;
}
