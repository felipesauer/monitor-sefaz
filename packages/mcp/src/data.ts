/**
 * Os dados que o servidor MCP lê: os mesmos JSONs que o site publica a cada
 * coleta (`data/status.json`, `data/incidents.json`, `data/news.json`,
 * `data/uptime-daily.json`, `data/monthly-reports.json`, `data/maintenance.json`,
 * `data/nfse.json`, `data/nfse-municipalities.json`). Os tipos aqui são só o pedaço que o servidor usa; o formato completo está em
 * `@monitor-sefaz/contracts`, que este pacote não importa para não ter dependências.
 */

import { failureReason, proxyHint } from './proxy.js';
import { isUptimeCount } from './uptime.js';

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
  /**
   * A última leitura do serviço, quando ele deixou de ser lido no meio do trecho. Com 24
   * horas sem leitura o trecho termina nela, sem ninguém ter visto a volta.
   */
  lastReadAt?: string;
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

/** Uma NT citada num aviso: o número se repete entre os documentos. */
export interface CitedNote {
  document: string;
  number: string;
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
  /** As NTs cujas datas este aviso do portal muda. */
  dateNotice?: CitedNote[];
  summary?: string;
  taxReform?: boolean;
}

export interface NewsFile {
  updatedAt: string;
  items: NewsItem[];
}

/** Leituras no ar e leituras no total: a disponibilidade é `no ar / total`. */
export type UptimeCount = [number, number];

/** Contadores por dia (`uptime-daily.json`), de uns 6 meses. */
export interface UptimeDaily {
  updatedAt: string;
  /** `{ "2026-12-15": { "NFe:SP": [287, 288] } }`, conferidos só na soma. */
  days: Record<string, Record<string, unknown>>;
}

/** O retrato de um mês fechado (`monthly-reports.json`). */
export interface MonthlyReport {
  /** `AAAA-MM`. */
  month: string;
  days: number;
  firstDay: string;
  lastDay: string;
  uptime: UptimeCount;
  documents: Record<string, UptimeCount>;
  ufs: {
    uf: string;
    uptime: UptimeCount;
    documents: Record<string, UptimeCount>;
    incidents: number;
  }[];
  incidentCount: number;
  incidentsSince: string | null;
}

/** Uma parada que o SVRS anunciou, com data. */
export interface PlannedOutage {
  title: string;
  link: string | null;
  documents: string[];
  /** O dia em Brasília (`AAAA-MM-DD`). */
  date: string;
  /** Início e fim (ISO 8601); `null` quando o aviso não diz com clareza. */
  start: string | null;
  end: string | null;
}

/** O que o portal do SVRS anuncia (`maintenance.json`). */
export interface Maintenance {
  updatedAt: string;
  /** O quadro "Janela de Manutenção": o que ele diz do domingo `sunday`. */
  window: { status: 'clear' | 'notice'; text: string; sunday: string; readAt: string } | null;
  outages: PlannedOutage[];
}

/** Uma API do Sistema Nacional da NFS-e (`nfse.json`). */
export interface NfseService {
  /** `sefin`, `adn`, `sefin-restrita`, `adn-restrita`. */
  id: string;
  name: string;
  environment: 'producao' | 'producao-restrita';
  /** O último estado lido; com `unread`, não vale para a última rodada. */
  status: 'online' | 'slow' | 'offline';
  /** A última rodada não leu esta API, por falha na rede da coleta: não é queda. */
  unread: boolean;
  /** O motivo, quando não está no ar. */
  detail: string | null;
  since: string | null;
  /** Fração das medidas no ar, de 0 a 1; `null` sem medidas. */
  uptime24h: number | null;
  uptime7d: number | null;
}

/** Uma queda de uma API de produção da NFS-e nos últimos 7 dias. */
export interface NfseIncident {
  id: string;
  name: string;
  start: string;
  end: string | null;
  detail: string | null;
}

export interface NfseFile {
  measuredAt: string;
  services: NfseService[];
  /** Da mais nova à mais antiga; `null` se o arquivo não as traz. */
  incidents: NfseIncident[] | null;
}

/** Adesão pela lista oficial de municípios conveniados. */
export type NfseMunicipalityStatus = 'inactive' | 'active' | 'issuer';

/** Nome, situação do convênio e início de vigência (ou data prevista). */
export type NfseMunicipalityRow = [string, NfseMunicipalityStatus, string | null];

export interface NfseMunicipalitiesFile {
  v: 1;
  listDate: string;
  checkedAt: string;
  sourceUrl: string;
  ufs: Record<string, NfseMunicipalityRow[]>;
}

/** De onde o servidor tira os dados. O Worker usa a rodada do KV; o stdio, o site. */
export interface DataSource {
  /** Endereço do site, usado nos links das respostas. */
  readonly siteUrl: string;
  status(): Promise<StatusSnapshot>;
  incidents(): Promise<IncidentArchive>;
  news(): Promise<NewsFile>;
  uptimeDaily(): Promise<UptimeDaily>;
  monthlyReports(): Promise<MonthlyReport[]>;
  maintenance(): Promise<Maintenance>;
  nfse(): Promise<NfseFile>;
  nfseMunicipalities(): Promise<NfseMunicipalitiesFile>;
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
  const valid = body.runs.filter(
    (r): r is IncidentRun =>
      isRecord(r) &&
      typeof r.id === 'string' &&
      typeof r.authorizer === 'string' &&
      isState(r.state) &&
      typeof r.start === 'string' &&
      (r.end === null || typeof r.end === 'string')
  );
  // Uma data ruim aqui não descarta a queda: ela só perde o "sem leitura desde".
  const runs = valid.map(({ lastReadAt, ...run }) =>
    isInstant(lastReadAt) ? { ...run, lastReadAt } : run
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

/** Valida o mínimo do `uptime-daily.json`; dia fora do formato é descartado. */
export function parseUptimeDaily(body: unknown): UptimeDaily {
  if (!isRecord(body) || typeof body.updatedAt !== 'string' || !isRecord(body.days)) {
    throw new Error('o uptime-daily.json veio num formato inesperado');
  }
  const days = Object.fromEntries(
    Object.entries(body.days).filter(
      (e): e is [string, Record<string, unknown>] =>
        /^\d{4}-\d{2}-\d{2}$/.test(e[0]) && isRecord(e[1])
    )
  );
  return { updatedAt: body.updatedAt, days };
}

function readCounts(value: unknown): Record<string, UptimeCount> | null {
  if (!isRecord(value)) return null;
  return Object.fromEntries(
    Object.entries(value).filter((e): e is [string, UptimeCount] => isUptimeCount(e[1]))
  );
}

function readReport(value: unknown): MonthlyReport | null {
  if (!isRecord(value) || typeof value.month !== 'string') return null;
  if (!/^\d{4}-\d{2}$/.test(value.month) || !isUptimeCount(value.uptime)) return null;
  const { days, firstDay, lastDay, incidentCount, incidentsSince } = value;
  const documents = readCounts(value.documents);
  const ufs = listOf(value.ufs, (row) => {
    if (!isRecord(row) || typeof row.uf !== 'string' || !isUptimeCount(row.uptime)) return null;
    const docs = readCounts(row.documents);
    if (!docs || typeof row.incidents !== 'number') return null;
    return { uf: row.uf, uptime: row.uptime, documents: docs, incidents: row.incidents };
  });
  if (!documents || !ufs || typeof days !== 'number' || typeof incidentCount !== 'number') {
    return null;
  }
  if (typeof firstDay !== 'string' || typeof lastDay !== 'string') return null;
  return {
    month: value.month,
    days,
    firstDay,
    lastDay,
    uptime: value.uptime,
    documents,
    ufs,
    incidentCount,
    incidentsSince: typeof incidentsSince === 'string' ? incidentsSince : null,
  };
}

/** Valida o mínimo do `monthly-reports.json`; mês fora do formato é descartado. */
export function parseMonthlyReports(body: unknown): MonthlyReport[] {
  const months = isRecord(body) ? listOf(body.months, readReport) : null;
  if (!months) throw new Error('o monthly-reports.json veio num formato inesperado');
  return months;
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
function readCitedNote(value: unknown): CitedNote | null {
  if (!isRecord(value)) return null;
  const [document, number] = [text(value.document), text(value.number)];
  return document && number ? { document, number } : null;
}

function checkNote(item: NewsItem): NewsItem {
  const { note, rollout, deadlines, dateNotice, summary, ...rest } = item;
  const readNoteOk = readNote(note);
  const rows = listOf(rollout, readRolloutRow);
  const dates = listOf(deadlines, readDeadline);
  const cited = listOf(dateNotice, readCitedNote);
  const cleanSummary = text(summary);
  return {
    ...rest,
    title: cleanPortalText(rest.title),
    source: cleanPortalText(rest.source),
    ...(cleanSummary !== null ? { summary: cleanSummary } : {}),
    ...(rows ? { rollout: rows } : {}),
    ...(readNoteOk ? { note: readNoteOk } : {}),
    ...(dates ? { deadlines: dates } : {}),
    ...(cited ? { dateNotice: cited } : {}),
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

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);
const isInstant = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

function readOutage(value: unknown): PlannedOutage | null {
  if (!isRecord(value) || !isDay(value.date) || !Array.isArray(value.documents)) return null;
  const title = text(value.title);
  if (title === null) return null;
  return {
    title,
    link: typeof value.link === 'string' ? value.link : null,
    documents: value.documents.filter((d): d is string => typeof d === 'string'),
    date: value.date,
    start: isInstant(value.start) ? value.start : null,
    end: isInstant(value.end) ? value.end : null,
  };
}

function readWindow(value: unknown): Maintenance['window'] {
  if (!isRecord(value) || !isDay(value.sunday) || !isInstant(value.readAt)) return null;
  const said = text(value.text);
  if (said === null || (value.status !== 'clear' && value.status !== 'notice')) return null;
  return { status: value.status, text: said, sunday: value.sunday, readAt: value.readAt };
}

/** Valida o mínimo do `maintenance.json`; parada fora do formato é descartada. */
export function parseMaintenance(body: unknown): Maintenance {
  const outages = isRecord(body) ? listOf(body.outages, readOutage) : null;
  if (!isRecord(body) || typeof body.updatedAt !== 'string' || !outages) {
    throw new Error('o maintenance.json veio num formato inesperado');
  }
  return { updatedAt: body.updatedAt, window: readWindow(body.window), outages };
}

const NFSE_STATUSES: readonly NfseService['status'][] = ['online', 'slow', 'offline'];

const ratio = (value: unknown): number | null =>
  typeof value === 'number' && value >= 0 && value <= 1 ? value : null;

function readNfseService(value: unknown): NfseService | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const name = text(value.name);
  const status = NFSE_STATUSES.find((s) => s === value.status);
  const { environment } = value;
  if (!name || !status) return null;
  if (environment !== 'producao' && environment !== 'producao-restrita') return null;
  return {
    id: value.id,
    name,
    environment,
    status,
    unread: value.unread === true,
    detail: text(value.detail),
    since: isInstant(value.since) ? value.since : null,
    uptime24h: ratio(value.uptime24h),
    uptime7d: ratio(value.uptime7d),
  };
}

function readNfseIncident(value: unknown): NfseIncident | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !isInstant(value.start)) return null;
  const name = text(value.name);
  if (!name || (value.end !== null && !isInstant(value.end))) return null;
  return { id: value.id, name, start: value.start, end: value.end, detail: text(value.detail) };
}

/** Valida o mínimo do `nfse.json`; API ou queda fora do formato é descartada. */
export function parseNfse(body: unknown): NfseFile {
  const services = isRecord(body) ? listOf(body.services, readNfseService) : null;
  if (!isRecord(body) || typeof body.measuredAt !== 'string' || !services) {
    throw new Error('o nfse.json veio num formato inesperado');
  }
  return {
    measuredAt: body.measuredAt,
    services,
    incidents: listOf(body.incidents, readNfseIncident),
  };
}

/** Uma lista incompleta ou inválida não permite concluir que um município está ausente. */
export function parseNfseMunicipalities(body: unknown): NfseMunicipalitiesFile {
  const invalid = () => new Error('o nfse-municipalities.json veio num formato inesperado');
  if (
    !isRecord(body) ||
    body.v !== 1 ||
    !isDay(body.listDate) ||
    !isInstant(body.checkedAt) ||
    typeof body.sourceUrl !== 'string' ||
    !URL.canParse(body.sourceUrl) ||
    !isRecord(body.ufs) ||
    Array.isArray(body.ufs)
  ) {
    throw invalid();
  }
  const source = new URL(body.sourceUrl);
  if (
    source.protocol !== 'https:' ||
    source.hostname !== 'www.gov.br' ||
    source.username ||
    source.password
  ) {
    throw invalid();
  }
  const ufs: Record<string, NfseMunicipalityRow[]> = {};
  for (const [uf, rows] of Object.entries(body.ufs)) {
    if (!/^[A-Z]{2}$/.test(uf) || !Array.isArray(rows)) throw invalid();
    ufs[uf] = rows.map((row: unknown): NfseMunicipalityRow => {
      if (!Array.isArray(row) || row.length !== 3) throw invalid();
      const [name, status, since] = row;
      if (
        typeof name !== 'string' ||
        !cleanPortalText(name) ||
        (status !== 'inactive' && status !== 'active' && status !== 'issuer') ||
        (since !== null && !isDay(since))
      ) {
        throw invalid();
      }
      return [cleanPortalText(name), status, since];
    });
  }
  return { v: 1, listDate: body.listDate, checkedAt: body.checkedAt, sourceUrl: source.href, ufs };
}

/** Normaliza o endereço do site para terminar em `/`. */
export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
}

/**
 * O endereço sem o usuário e a senha, e o cabeçalho que os leva: o `fetch` recusa um
 * endereço com senha e a repete no erro. O endereço também aparece nas respostas, então
 * a senha não pode ficar nele.
 */
export function splitCredentials(siteUrl: string): { url: string; authorization?: string } {
  if (!URL.canParse(siteUrl)) return { url: siteUrl };
  const url = new URL(siteUrl);
  if (!url.username && !url.password) return { url: siteUrl };
  const pair = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  url.username = '';
  url.password = '';
  const bytes = String.fromCharCode(...new TextEncoder().encode(pair));
  return { url: url.href, authorization: `Basic ${btoa(bytes)}` };
}

/** Prazo de cada leitura do site, do pedido ao fim do corpo. */
export const FETCH_TIMEOUT_MS = 10_000;

function timeoutError(file: string, hint = ''): Error {
  return new Error(`o site não respondeu em ${FETCH_TIMEOUT_MS / 1000} s para ${file}${hint}`);
}

/** O erro do `fetch` em português: ele só diz "fetch failed", e o motivo vem no `cause`. */
function readFailure(err: unknown, url: URL, file: string): unknown {
  if (!(err instanceof Error)) return err;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') {
    return timeoutError(file, proxyHint(url));
  }
  if (!(err.cause instanceof Error)) return err;
  const reason = failureReason(err.cause);
  return new Error(`sem conexão com ${url.host} para ${file} (${reason})${proxyHint(url)}`);
}

/** Uma página HTML no lugar do JSON (um login, por exemplo) vira um erro que diz isso. */
function parseJson(text: string, file: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`o site não respondeu com um JSON em ${file}: confira o endereço`);
  }
}

/** Baixa um JSON de `data/` do site. */
export async function fetchSiteJson(
  siteUrl: string,
  file: string,
  fetchImpl: typeof fetch = fetch
): Promise<unknown> {
  const { url: site, authorization } = splitCredentials(siteUrl);
  const url = new URL(`data/${file}`, normalizeSiteUrl(site));
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json', ...(authorization ? { authorization } : {}) },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`o site respondeu HTTP ${res.status} para ${file}`);
    return parseJson(await res.text(), file);
  } catch (err) {
    throw readFailure(err, url, file);
  }
}

/**
 * Espera a leitura até o prazo. O sinal do `fetch` já aborta o pedido; este prazo é de
 * quem espera: no Worker, a busca guardada pode ser de outra requisição, que acabou
 * antes, e aí ela nunca termina.
 */
function withDeadline<T>(value: Promise<T>, file: string, siteUrl: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const hint = URL.canParse(siteUrl) ? proxyHint(new URL(siteUrl)) : '';
      reject(timeoutError(file, hint));
    }, FETCH_TIMEOUT_MS);
    value.then(resolve, reject).finally(() => clearTimeout(timer));
  });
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
  const source = normalizeSiteUrl(siteUrl);
  const base = normalizeSiteUrl(splitCredentials(siteUrl).url);
  const cache = new Map<string, { at: number; value: Promise<unknown> }>();

  function load<T>(file: string, parse: (body: unknown) => T): Promise<T> {
    let entry = cache.get(file);
    if (!entry || now() - entry.at >= cacheMs) {
      // Guarda a busca em andamento: chamadas juntas (um lote) usam o mesmo download.
      entry = { at: now(), value: fetchSiteJson(source, file, fetchImpl).then(parse) };
      cache.set(file, entry);
    }
    const used = entry;
    const value = withDeadline(used.value as Promise<T>, file, siteUrl);
    // Falha não fica guardada; só sai do cache a busca que falhou, e não a que veio depois.
    value.catch(() => {
      if (cache.get(file) === used) cache.delete(file);
    });
    return value;
  }

  return {
    siteUrl: base,
    status: () => load('status.json', parseStatus),
    incidents: () => load('incidents.json', parseIncidents),
    news: () => load('news.json', parseNews),
    uptimeDaily: () => load('uptime-daily.json', parseUptimeDaily),
    monthlyReports: () => load('monthly-reports.json', parseMonthlyReports),
    maintenance: () => load('maintenance.json', parseMaintenance),
    nfse: () => load('nfse.json', parseNfse),
    nfseMunicipalities: () => load('nfse-municipalities.json', parseNfseMunicipalities),
  };
}
