import { failureReason, proxyHint } from './proxy.js';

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

/** Ordem e sigla dos documentos, copiadas do catalog como o `SVC`; um teste compara as duas. */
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
/** Os códigos dos documentos (`NFe`, `CTe`...), na ordem do catalog. */
export const DOC_ORDER: readonly string[] = Object.keys(DOC_LABEL);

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

/**
 * As UFs que vão para o SVC-RS na contingência, por documento, e o SVC das outras. É a
 * tabela do `@monitor-sefaz/catalog`, copiada para o CLI não ter dependências; um teste
 * compara as duas. Os outros documentos não têm SVC.
 */
const SVC: Record<string, { svcRs: readonly string[]; others: string }> = {
  NFe: { svcRs: ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'], others: 'SVC-AN' },
  CTe: { svcRs: ['AP', 'MS', 'MT', 'PE', 'RR', 'SP'], others: 'SVC-SP' },
};

/** O SVC que atende o documento na UF ("SVC-AN"), ou `null` quando ele não tem um. */
export function svcOf(document: string, uf: string): string | null {
  const svc = SVC[document];
  if (!svc) return null;
  return svc.svcRs.includes(uf) ? 'SVC-RS' : svc.others;
}

/** "Contingência (SVC-AN)", ou só o estado. */
export function stateText({ state, document, uf }: ServiceStatus): string {
  const svc = state === 'CONTINGENCY' ? svcOf(document, uf) : null;
  return svc ? `${STATE_LABEL[state]} (${svc})` : STATE_LABEL[state];
}

/** Um filtro do pedido: um valor, vários, ou nenhum (tudo). */
export type Filter = string | readonly string[];

/** O filtro como lista, sem repetição. Vazia = tudo. */
export function filterList(filter?: Filter): string[] {
  if (filter === undefined) return [];
  return [...new Set(typeof filter === 'string' ? [filter] : filter)];
}

/** Serviços de uma UF, na ordem dos documentos. */
export function servicesOf(snapshot: StatusSnapshot, uf: string): ServiceStatus[] {
  return snapshot.services
    .filter((s) => s.uf === uf)
    .sort((a, b) => docRank(a.document) - docRank(b.document));
}

/** Leitura mais velha que isso não diz como a SEFAZ está agora: a coleta roda a cada 5 minutos. */
export const STALE_AFTER_MS = 20 * 60_000;

/** A leitura tem mais de `STALE_AFTER_MS`, ou veio sem uma data que se possa ler. */
export function isStale(generatedAt: string, now: number): boolean {
  const at = Date.parse(generatedAt);
  return Number.isNaN(at) || now - at > STALE_AFTER_MS;
}

/**
 * Os serviços que nenhuma fonte pública traz: a falta deles não quer dizer que a leitura
 * falhou. Todos os outros têm fonte.
 */
const WITHOUT_SOURCE: ReadonlySet<string> = new Set(['NF3e:MT']);

/** Um documento sem leitura, e em quais UFs. */
export interface UnreadGap {
  document: string;
  ufs: string[];
}

/** O que falta na leitura dentro do pedido (as UFs e os documentos, ou todos). */
export function unreadIn(
  services: readonly Pick<ServiceStatus, 'document' | 'uf'>[],
  uf?: Filter,
  doc?: Filter
): UnreadGap[] {
  const read = new Set(services.map((s) => `${s.document}:${s.uf}`));
  const ufs = filterList(uf);
  const docs = filterList(doc);
  return (docs.length ? docs.sort((a, b) => docRank(a) - docRank(b)) : DOC_ORDER)
    .map((document) => ({
      document,
      ufs: (ufs.length ? ufs : UFS).filter((u) => !read.has(`${document}:${u}`)),
    }))
    .filter((gap) => gap.ufs.length > 0);
}

/**
 * Falta leitura para dizer que o pedido está normal? Vale quando nada foi lido, ou
 * quando não veio um serviço que tem fonte. O que foi pedido pelo nome, com a UF e o
 * documento, conta mesmo sem fonte: quem pediu precisa saber que não há resposta.
 */
export function lacksReading(
  services: readonly Pick<ServiceStatus, 'document' | 'uf'>[],
  uf?: Filter,
  doc?: Filter
): boolean {
  const ufs = filterList(uf);
  const docs = filterList(doc);
  const scope = services.filter(
    (s) => (!ufs.length || ufs.includes(s.uf)) && (!docs.length || docs.includes(s.document))
  );
  if (scope.length === 0) return true;
  const named = ufs.length > 0 && docs.length > 0;
  return unreadIn(scope, ufs, docs).some((gap) =>
    gap.ufs.some((u) => named || !WITHOUT_SOURCE.has(`${gap.document}:${u}`))
  );
}

/** Dá para ler o status deste endereço? `localhost:3333`, sem o `http://`, não serve. */
export function isSiteUrl(url: string): boolean {
  try {
    return /^https?:$/.test(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * O endereço sem o usuário e a senha, e o cabeçalho que os leva: o `fetch` recusa um
 * endereço com senha e a repete no erro.
 */
export function splitCredentials(siteUrl: string): { url: string; authorization?: string } {
  const url = new URL(siteUrl);
  if (!url.username && !url.password) return { url: siteUrl };
  const pair = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  url.username = '';
  url.password = '';
  return { url: url.href, authorization: `Basic ${Buffer.from(pair).toString('base64')}` };
}

/** Prazo de cada leitura do site, do pedido ao fim do corpo. */
export const FETCH_TIMEOUT_MS = 15_000;

/** O erro do `fetch` em português: ele só diz "fetch failed", e o motivo vem no `cause`. */
function readFailure(err: unknown, url: URL, timeoutMs: number): Error {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return new Error(
      `o site não respondeu em ${(timeoutMs / 1000).toLocaleString('pt-BR')} s${proxyHint(url)}`
    );
  }
  const cause = err instanceof Error ? err.cause : undefined;
  if (cause instanceof Error) {
    return new Error(`sem conexão com ${url.host} (${failureReason(cause)})${proxyHint(url)}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** Baixa um arquivo do site (`data/status.json`, por exemplo), com o erro em português. */
export async function fetchSiteText(
  siteUrl: string,
  path: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<string> {
  const { url: site, authorization } = splitCredentials(siteUrl);
  const base = site.endsWith('/') ? site : `${site}/`;
  const url = new URL(path, base);
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json', ...(authorization ? { authorization } : {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`o site respondeu HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    throw readFailure(err, url, timeoutMs);
  }
}

/** Lê e valida o mínimo do `status.json` publicado. */
export async function fetchStatus(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<StatusSnapshot> {
  return parseStatus(await fetchSiteText(siteUrl, 'data/status.json', fetchImpl, timeoutMs));
}

function parseStatus(text: string): StatusSnapshot {
  let body: Partial<StatusSnapshot> | null = null;
  try {
    body = JSON.parse(text) as Partial<StatusSnapshot> | null;
  } catch {
    // Não é JSON (uma página de login, por exemplo): cai no erro de formato.
  }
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
