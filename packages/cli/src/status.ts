/** Endereço público do Monitor SEFAZ; o CLI lê o `data/status.json` dele. */
export const DEFAULT_SITE_URL = 'https://felipesauer.github.io/monitor-sefaz/';

/** As 27 UFs, na ordem do site. Mantida aqui para o CLI não ter dependências. */
export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
] as const;

export type State = 'OPERATIONAL' | 'CONTINGENCY' | 'SLOWDOWN' | 'DOWN' | 'ERROR';

/** O pedaço do `status.json` que o CLI usa. */
export interface ServiceStatus {
  document: string;
  uf: string;
  state: State;
  cStat: number | null;
  xMotivo: string | null;
}

export interface StatusSnapshot {
  generatedAt: string;
  services: ServiceStatus[];
}

/** Rótulos dos estados, os mesmos do site. */
export const STATE_LABEL: Record<State, string> = {
  OPERATIONAL: 'Operacional',
  CONTINGENCY: 'Contingência',
  SLOWDOWN: 'Instável',
  DOWN: 'Indisponível',
  ERROR: 'Sem dados',
};

/** Ordem e sigla de exibição dos documentos. */
const DOC_LABEL: Record<string, string> = {
  NFe: 'NF-e',
  NFCe: 'NFC-e',
  CTe: 'CT-e',
  MDFe: 'MDF-e',
  DCe: 'DC-e',
  BPe: 'BP-e',
  NFCom: 'NFCom',
  NF3e: 'NF3e',
};
const DOC_ORDER = Object.keys(DOC_LABEL);

/**
 * O código do documento (`NFe`, `CTe`...) a partir do que a pessoa digitou:
 * `nfe`, `NF-e` e `NFE` valem. Desconhecido → `null`.
 */
export function docKey(input: string): string | null {
  const wanted = input.replace(/-/g, '').toLowerCase();
  return DOC_ORDER.find((d) => d.toLowerCase() === wanted) ?? null;
}

/** As siglas aceitas, para a mensagem de erro. */
export const DOC_LABELS: readonly string[] = Object.values(DOC_LABEL);

export function docLabel(document: string): string {
  return DOC_LABEL[document] ?? document;
}

function docRank(document: string): number {
  const i = DOC_ORDER.indexOf(document);
  return i < 0 ? DOC_ORDER.length : i;
}

/** Serviços de uma UF, na ordem dos documentos. */
export function servicesOf(snapshot: StatusSnapshot, uf: string): ServiceStatus[] {
  return snapshot.services
    .filter((s) => s.uf === uf)
    .sort((a, b) => docRank(a.document) - docRank(b.document));
}

/** Lê e valida o mínimo do `status.json` publicado. */
export async function fetchStatus(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<StatusSnapshot> {
  const base = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  const res = await fetchImpl(new URL('data/status.json', base), {
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`o site respondeu HTTP ${res.status}`);
  const body = (await res.json()) as Partial<StatusSnapshot> | null;
  if (!body || typeof body.generatedAt !== 'string' || !Array.isArray(body.services)) {
    throw new Error('o status.json veio num formato inesperado');
  }
  const services = body.services.filter(
    (s): s is ServiceStatus =>
      !!s &&
      typeof s.document === 'string' &&
      typeof s.uf === 'string' &&
      typeof s.state === 'string' &&
      s.state in STATE_LABEL
  );
  return { generatedAt: body.generatedAt, services };
}
