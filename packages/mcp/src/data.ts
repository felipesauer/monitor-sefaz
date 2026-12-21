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

/** O maior trecho de texto de portal que chega ao assistente, por campo. */
const MAX_PORTAL_TEXT = 600;

/**
 * Texto de portal ou de PDF numa linha só, sem caracteres de controle nem de
 * formatação (direção, largura zero) e com tamanho limitado. Vale para tudo que
 * sai do `news.json`: o texto vai para o contexto do assistente como dado.
 */
export function cleanPortalText(value: string, max = MAX_PORTAL_TEXT): string {
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' ? cleanPortalText(value) : null;

const textOrNull = (value: unknown): string | null | undefined =>
  value === null ? null : (text(value) ?? undefined);

/** Os itens de uma lista que passam em `read`; os que não passam saem. */
function listOf<T>(value: unknown, read: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => {
    const ok = read(entry);
    return ok === null ? [] : [ok];
  });
}

const IMPACTS: readonly NoteContent['impact'][number][] = ['event', 'layout', 'validation', 'tax'];

function readNote(value: unknown): NoteContent | null {
  if (!isRecord(value)) return null;
  const impact = listOf(value.impact, (i) =>
    IMPACTS.includes(i as NoteContent['impact'][number])
      ? (i as NoteContent['impact'][number])
      : null
  );
  const changes = listOf(value.changes, text);
  const events = listOf(value.events, (e) => {
    const code = isRecord(e) ? text(e.code) : null;
    const name = isRecord(e) ? text(e.name) : null;
    return code !== null && name !== null ? { code, name } : null;
  });
  const rules = listOf(value.rules, (r) => {
    const cStat = isRecord(r) ? text(r.cStat) : null;
    const message = isRecord(r) ? text(r.message) : null;
    return cStat !== null && message !== null ? { cStat, message } : null;
  });
  return impact && changes && events && rules ? { impact, changes, events, rules } : null;
}

function readRolloutRow(value: unknown): RolloutRow | null {
  if (!isRecord(value)) return null;
  const version = text(value.version);
  const scope = textOrNull(value.scope);
  const homologation = textOrNull(value.homologation);
  const production = textOrNull(value.production);
  if (version === null || scope === undefined || homologation === undefined) return null;
  if (production === undefined) return null;
  return { version, scope, homologation, production };
}

function readDeadline(value: unknown): { what: string; date: string } | null {
  const what = isRecord(value) ? text(value.what) : null;
  const date = isRecord(value) ? text(value.date) : null;
  return what !== null && date !== null ? { what, date } : null;
}

/**
 * Limpa o texto de portal de uma publicação e tira o cronograma, o conteúdo da NT
 * ou as datas que vierem fora do formato, mantendo a publicação.
 */
function checkNote(item: NewsItem): NewsItem {
  const { note, rollout, deadlines, summary, ...rest } = item;
  const readNoteOk = readNote(note);
  const rows = listOf(rollout, readRolloutRow);
  const dates = listOf(deadlines, readDeadline);
  const cleanSummary = text(summary);
  return {
    ...rest,
    title: cleanPortalText(rest.title),
    source: cleanPortalText(rest.source),
    ...(cleanSummary !== null ? { summary: cleanSummary } : {}),
    ...(rows ? { rollout: rows } : {}),
    ...(readNoteOk ? { note: readNoteOk } : {}),
    ...(dates ? { deadlines: dates } : {}),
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
