/**
 * As fontes de status que este contrato conhece, sem o Zod: o schema, o site e a
 * coleta leem a mesma lista. Fonte nova entra aqui.
 */
export const STATUS_SOURCES = [
  'integranotas',
  'availability',
  'svrs',
  'sefapr',
  'sefazms',
] as const;

/** Diz se o texto é uma fonte que este contrato conhece. */
export function isKnownStatusSource(value: string): value is (typeof STATUS_SOURCES)[number] {
  return (STATUS_SOURCES as readonly string[]).includes(value);
}
