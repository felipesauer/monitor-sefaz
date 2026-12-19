/**
 * Os dados que o servidor MCP lê: os mesmos JSONs que o site publica a cada
 * coleta (`data/status.json`, `data/incidents.json`, `data/news.json`). Os tipos
 * aqui são só o pedaço que o servidor usa; o formato completo está em
 * `@monitor-sefaz/contracts`, que este pacote não importa para não ter dependências.
 */

/** Endereço público do Monitor SEFAZ. */
export const DEFAULT_SITE_URL = 'https://felipesauer.github.io/monitor-sefaz/';

export type State = 'OPERATIONAL' | 'CONTINGENCY' | 'SLOWDOWN' | 'DOWN' | 'ERROR';

export const STATES: readonly State[] = ['OPERATIONAL', 'CONTINGENCY', 'SLOWDOWN', 'DOWN', 'ERROR'];

export interface ServiceStatus {
  /** `{document}:{uf}`, por exemplo `NFe:MT`. */
  id: string;
  document: string;
  uf: string;
  authorizer: string;
  state: State;
  cStat: number | null;
  xMotivo: string | null;
  latencyMs?: number;
  checkedAt?: string;
}

export interface StatusSnapshot {
  generatedAt: string;
  services: ServiceStatus[];
}

/** Um trecho fora do ar ou instável de um serviço (`incidents.json`). */
export interface IncidentRun {
  id: string;
  authorizer: string;
  state: State;
  start: string;
  end: string | null;
}

export interface IncidentArchive {
  since: string;
  updatedAt: string;
  runs: IncidentRun[];
  /** Serviços que o monitor passou a ler depois de `since`, e desde quando. */
  readSince?: Record<string, string>;
}

/** Uma linha do cronograma de uma Nota Técnica, com as datas como ela escreve. */
export interface RolloutRow {
  version: string;
  scope: string | null;
  homologation: string | null;
  production: string | null;
}

/** O que a Nota Técnica mexe, com as palavras dela. */
export interface NoteContent {
  impact: ('event' | 'layout' | 'validation' | 'tax')[];
  changes: string[];
  events: { code: string; name: string }[];
  rules: { cStat: string; message: string }[];
}

export interface NewsItem {
  title: string;
  link: string | null;
  source: string;
  category: string;
  documents: string[];
  publishedAt: string | null;
  firstSeenAt: string;
  /** As datas da tabela da Nota Técnica, a versão vigente por último. */
  rollout?: RolloutRow[];
  note?: NoteContent;
  /** Datas de obrigatoriedade fixadas por um ato (`AAAA-MM-DD`). */
  deadlines?: { what: string; date: string }[];
  summary?: string;
  taxReform?: boolean;
}

export interface NewsFile {
  updatedAt: string;
  items: NewsItem[];
}

/** De onde o servidor tira os dados. O Worker usa a rodada do KV; o stdio, o site. */
export interface DataSource {
  /** Endereço do site, usado nos links das respostas. */
  readonly siteUrl: string;
  status(): Promise<StatusSnapshot>;
  incidents(): Promise<IncidentArchive>;
  news(): Promise<NewsFile>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isState(value: unknown): value is State {
  return typeof value === 'string' && (STATES as readonly string[]).includes(value);
}

/** Valida o mínimo do `status.json`; serviço fora do formato é descartado. */
export function parseStatus(body: unknown): StatusSnapshot {
  if (!isRecord(body) || typeof body.generatedAt !== 'string' || !Array.isArray(body.services)) {
    throw new Error('o status.json veio num formato inesperado');
  }
  const services = body.services.filter(
    (s): s is ServiceStatus =>
      isRecord(s) &&
      typeof s.id === 'string' &&
      typeof s.document === 'string' &&
      typeof s.uf === 'string' &&
      typeof s.authorizer === 'string' &&
      isState(s.state)
  );
  return { generatedAt: body.generatedAt, services };
}

/** Valida o mínimo do `incidents.json`. */
export function parseIncidents(body: unknown): IncidentArchive {
  if (!isRecord(body) || typeof body.updatedAt !== 'string' || !Array.isArray(body.runs)) {
    throw new Error('o incidents.json veio num formato inesperado');
  }
  const runs = body.runs.filter(
    (r): r is IncidentRun =>
      isRecord(r) &&
      typeof r.id === 'string' &&
      typeof r.authorizer === 'string' &&
      isState(r.state) &&
      typeof r.start === 'string' &&
      (r.end === null || typeof r.end === 'string')
  );
  const since = typeof body.since === 'string' ? body.since : body.updatedAt;
  const readSince = isRecord(body.readSince)
    ? Object.fromEntries(
        Object.entries(body.readSince).filter(
          (e): e is [string, string] => typeof e[1] === 'string'
        )
      )
    : {};
  return { since, updatedAt: body.updatedAt, runs, readSince };
}

/** Tira o cronograma ou o conteúdo da NT que vier fora do formato, e mantém a publicação. */
function checkNote(item: NewsItem): NewsItem {
  const { note, rollout, deadlines, ...rest } = item;
  const noteOk =
    isRecord(note) &&
    [note.impact, note.changes, note.events, note.rules].every((list) => Array.isArray(list));
  return {
    ...rest,
    ...(Array.isArray(rollout) && rollout.every(isRecord) ? { rollout } : {}),
    ...(noteOk ? { note } : {}),
    ...(Array.isArray(deadlines) && deadlines.every(isRecord) ? { deadlines } : {}),
  };
}

/** Valida o mínimo do `news.json`. */
export function parseNews(body: unknown): NewsFile {
  if (!isRecord(body) || typeof body.updatedAt !== 'string' || !Array.isArray(body.items)) {
    throw new Error('o news.json veio num formato inesperado');
  }
  const items = body.items.filter(
    (n): n is NewsItem =>
      isRecord(n) &&
      typeof n.title === 'string' &&
      typeof n.source === 'string' &&
      typeof n.category === 'string' &&
      Array.isArray(n.documents) &&
      typeof n.firstSeenAt === 'string'
  );
  return { updatedAt: body.updatedAt, items: items.map(checkNote) };
}

/** Normaliza o endereço do site para terminar em `/`. */
export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
}

/** Baixa um JSON de `data/` do site. */
export async function fetchSiteJson(
  siteUrl: string,
  file: string,
  fetchImpl: typeof fetch = fetch
): Promise<unknown> {
  const res = await fetchImpl(new URL(`data/${file}`, normalizeSiteUrl(siteUrl)), {
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`o site respondeu HTTP ${res.status} para ${file}`);
  return res.json();
}

/**
 * Lê tudo do site publicado. Cada arquivo fica guardado por `cacheMs` (padrão
 * 60 s): a coleta roda a cada 5 minutos, e um assistente costuma chamar mais de
 * uma ferramenta seguida.
 */
export function siteDataSource(
  siteUrl: string = DEFAULT_SITE_URL,
  options: { fetch?: typeof fetch; cacheMs?: number; now?: () => number } = {}
): DataSource {
  const fetchImpl = options.fetch ?? fetch;
  const cacheMs = options.cacheMs ?? 60_000;
  const now = options.now ?? Date.now;
  const base = normalizeSiteUrl(siteUrl);
  const cache = new Map<string, { at: number; value: Promise<unknown> }>();

  function load<T>(file: string, parse: (body: unknown) => T): Promise<T> {
    const hit = cache.get(file);
    if (hit && now() - hit.at < cacheMs) return hit.value as Promise<T>;
    // Guarda a busca em andamento: chamadas juntas (um lote) usam o mesmo download.
    const value = fetchSiteJson(base, file, fetchImpl).then(parse);
    cache.set(file, { at: now(), value });
    value.catch(() => cache.delete(file));
    return value;
  }

  return {
    siteUrl: base,
    status: () => load('status.json', parseStatus),
    incidents: () => load('incidents.json', parseIncidents),
    news: () => load('news.json', parseNews),
  };
}
