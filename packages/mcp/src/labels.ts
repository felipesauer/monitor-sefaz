import type { State } from './data.js';

/** As 27 UFs e o nome de cada uma. */
export const UF_NAMES = {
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
} as const;

export type Uf = keyof typeof UF_NAMES;
export const UFS = Object.keys(UF_NAMES) as Uf[];

/**
 * Documentos na ordem do site, com a sigla de exibição. É a tabela do `@monitor-sefaz/catalog`,
 * copiada para o MCP não ter dependências; um teste compara as duas.
 */
export const DOC_LABEL = {
  NFe: 'NF-e',
  NFCe: 'NFC-e',
  CTe: 'CT-e',
  MDFe: 'MDF-e',
  DCe: 'DC-e',
  BPe: 'BP-e',
  NFCom: 'NFCom',
  NF3e: 'NF3e',
} as const;

export type Doc = keyof typeof DOC_LABEL;
export const DOCS = Object.keys(DOC_LABEL) as Doc[];

export function docLabel(document: string): string {
  return (DOC_LABEL as Record<string, string>)[document] ?? document;
}

export function docRank(document: string): number {
  const i = (DOCS as string[]).indexOf(document);
  return i < 0 ? DOCS.length : i;
}

/** Rótulos dos estados, os mesmos do site. */
export const STATE_LABEL: Record<State, string> = {
  OPERATIONAL: 'Operacional',
  CONTINGENCY: 'Contingência',
  SLOWDOWN: 'Instável',
  DOWN: 'Indisponível',
  ERROR: 'Sem dados',
};

/** No ar: operando normalmente ou pela contingência (SVC). A mesma regra do site. */
export function isUp(state: State): boolean {
  return state === 'OPERATIONAL' || state === 'CONTINGENCY';
}

/** Sem acento e em minúsculas, para comparar. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Aceita "MT", "mt", "SEFAZ-MT" ou "Mato Grosso". */
export function parseUf(input: string): Uf | null {
  const text = fold(input).replace(/^sefaz[\s-]*/, '');
  const code = text.toUpperCase();
  if (code in UF_NAMES) return code as Uf;
  const byName = UFS.find((uf) => fold(UF_NAMES[uf]) === text);
  return byName ?? null;
}

/** Aceita "NFe", "NF-e", "nfe" e assim por diante. */
export function parseDoc(input: string): Doc | null {
  const text = fold(input).replace(/[\s-]/g, '');
  return DOCS.find((d) => d.toLowerCase() === text) ?? null;
}

/** A pessoa pediu a NFS-e ("NFS-e", "nfse")? Ela não passa pela SEFAZ e não está em `DOCS`. */
export function isNfse(input: string): boolean {
  return fold(input).replace(/[\s-]/g, '') === 'nfse';
}

const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

/** "16/12/2026, 13:00", no horário de Brasília. */
export function brasilia(ms: number): string {
  return dateTimeFmt.format(ms);
}

/** "35 min", "2 h 10 min", "3 dias e 4 h". */
export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const h = hours % 24;
  const dayText = days === 1 ? '1 dia' : `${days} dias`;
  return h ? `${dayText} e ${h} h` : dayText;
}

/** Texto de portal numa linha só, sem caracteres de controle e com tamanho limitado. */
export function portalText(value: string, max: number): string {
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}
