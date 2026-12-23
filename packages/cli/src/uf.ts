import { UFS } from './status.js';

/** Nomes das UFs, mantidos no CLI para não adicionar dependências em execução. */
export const UF_NAMES: Record<(typeof UFS)[number], string> = {
  AC: 'Acre',
  AL: 'Alagoas',
  AM: 'Amazonas',
  AP: 'Amapá',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MG: 'Minas Gerais',
  MS: 'Mato Grosso do Sul',
  MT: 'Mato Grosso',
  PA: 'Pará',
  PB: 'Paraíba',
  PE: 'Pernambuco',
  PI: 'Piauí',
  PR: 'Paraná',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RO: 'Rondônia',
  RR: 'Roraima',
  RS: 'Rio Grande do Sul',
  SC: 'Santa Catarina',
  SE: 'Sergipe',
  SP: 'São Paulo',
  TO: 'Tocantins',
};

function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Aceita sigla, nome com ou sem acento e o prefixo SEFAZ. */
export function parseUf(input: string): (typeof UFS)[number] | null {
  const text = fold(input).replace(/^sefaz[\s-]*/, '');
  const code = text.toUpperCase();
  if ((UFS as readonly string[]).includes(code)) return code as (typeof UFS)[number];
  return UFS.find((uf) => fold(UF_NAMES[uf]) === text) ?? null;
}
