import https from 'node:https';
import { performance } from 'node:perf_hooks';

/**
 * A medição da NFS-e Nacional, a mesma na coleta do site e no self-host. Como o
 * resto do core, não depende de `@monitor-sefaz/contracts`: os tipos abaixo têm o
 * formato do `nfse.json` (`NfseFile`) e dos avisos (`NfseEvent`)
 * de lá, e quem consome confere o arquivo pelo schema dele.
 */

/** No ar, lenta ou fora do ar. */
export type NfseStatus = 'online' | 'slow' | 'offline';

/** O ambiente da API: produção ou produção restrita (testes). */
export type NfseEnvironment = 'producao' | 'producao-restrita';

/** Uma API no arquivo publicado (`NfseService` no contracts). */
export interface NfseService {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly environment: NfseEnvironment;
  readonly url: string;
  readonly status: NfseStatus;
  readonly unread?: boolean;
  readonly httpStatus: number | null;
  readonly handshakeMs: number | null;
  readonly responseMs: number | null;
  readonly detail?: string;
  readonly since: string | null;
  readonly uptime24h: number | null;
  readonly uptime7d: number | null;
  readonly strip: string;
  readonly latency: (number | null)[];
}

/** Uma queda de uma API de produção (`NfseIncident` no contracts). */
export interface NfseIncident {
  readonly id: string;
  readonly name: string;
  readonly start: string;
  readonly end: string | null;
  readonly detail?: string;
}

/** O arquivo publicado, `nfse.json` (`NfseFile` no contracts). */
export interface NfseFile {
  readonly v: 1;
  readonly measuredAt: string;
  readonly start: string;
  readonly stepMinutes: number;
  readonly services: NfseService[];
  readonly incidents: NfseIncident[];
}

/** Um aviso de queda ou de volta (`NfseEvent` no contracts). */
export interface NfseEvent {
  readonly type: 'NFSE_DOWN' | 'NFSE_RECOVERED';
  readonly serviceId: string;
  readonly occurredAt: string;
  readonly payload: Record<string, unknown>;
}

/** `host:porta` de uma URL, a chave que a sonda de confirmação recebe. */
export function nfseHostKey(url: string): string {
  const u = new URL(url);
  return `${u.hostname}:${u.port || '443'}`;
}

/** A mediana em ms inteiros; `null` sem valores. */
function medianMs(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2);
}

/**
 * As APIs do Sistema Nacional da NFS-e. A coleta não emite nota (a API pede
 * certificado A1): abre a página pública de documentação de cada uma, no mesmo
 * servidor que atende as chamadas, e cronometra a conexão, o TLS e a resposta.
 * Endereços da página "APIs: Prod. Restrita e Produção" da documentação técnica
 * em gov.br/nfse.
 */
export interface NfseApi {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly environment: NfseEnvironment;
  readonly url: string;
}

export const NFSE_APIS: readonly NfseApi[] = [
  {
    id: 'sefin',
    name: 'Sefin Nacional',
    role: 'Recebe a DPS e emite a NFS-e, e registra cancelamentos e outros eventos.',
    environment: 'producao',
    url: 'https://sefin.nfse.gov.br/SefinNacional/docs/index',
  },
  {
    id: 'adn',
    name: 'ADN (Ambiente de Dados Nacional)',
    role: 'Guarda e distribui as NFS-e: consulta e download por contribuintes e municípios.',
    environment: 'producao',
    url: 'https://adn.nfse.gov.br/contribuintes/docs/index.html',
  },
  {
    id: 'sefin-restrita',
    name: 'Sefin Nacional',
    role: 'O mesmo serviço de emissão, no ambiente de testes.',
    environment: 'producao-restrita',
    url: 'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index',
  },
  {
    id: 'adn-restrita',
    name: 'ADN (Ambiente de Dados Nacional)',
    role: 'O mesmo serviço de consulta e distribuição, no ambiente de testes.',
    environment: 'producao-restrita',
    url: 'https://adn.producaorestrita.nfse.gov.br/contribuintes/docs/index.html',
  },
];

/** Acima disso até a resposta, a API conta como lenta. */
export const NFSE_SLOW_MS = 5000;
export const NFSE_TIMEOUT_MS = 15_000;
/** A janela guardada entre as coletas. */
export const NFSE_WINDOW_MS = 7 * 24 * 60 * 60_000;
/** O resumo de 24 h publicado, em intervalos deste tamanho. */
export const NFSE_STEP_MINUTES = 15;
const DAY_MS = 24 * 60 * 60_000;

export interface NfseSample {
  readonly id: string;
  readonly status: NfseStatus;
  readonly httpStatus: number | null;
  readonly handshakeMs: number | null;
  readonly responseMs: number | null;
  readonly detail?: string;
  /** Falhou sem nem abrir a conexão TCP: pode ser a rede da coleta (`confirmNfse`). */
  readonly noConnection?: true;
  /**
   * Sem leitura na rodada: a coleta não conectou, mas uma sonda no Brasil
   * alcançou o servidor. Não entra na janela, nem no dia, nem nas quedas.
   */
  readonly unread?: true;
}

/** O resultado cru de uma requisição: o que a sonda viu, antes de dar o estado. */
export interface NfseProbeResult {
  readonly httpStatus: number | null;
  readonly handshakeMs: number | null;
  readonly responseMs: number | null;
  readonly error?: string;
  /**
   * O servidor respondeu ao handshake com um alerta de certificado: ele pede o
   * certificado digital do cliente (mTLS), como o ADN. Está no ar.
   */
  readonly tlsAlert?: boolean;
  /** Se a conexão TCP abriu (o evento `connect` do socket); ausente, não se sabe. */
  readonly connected?: boolean;
}

/** O que a página diz de uma API que pede certificado digital. */
export const NFSE_MTLS_DETAIL =
  'pede certificado digital: o servidor respondeu e recusou a conexão sem ele';

/** Alertas de TLS que querem dizer "mande um certificado": o servidor está respondendo. */
const CERT_ALERT =
  /ALERT_(HANDSHAKE_FAILURE|BAD_CERTIFICATE|CERTIFICATE_REQUIRED|CERTIFICATE_UNKNOWN)/;

/** Se o erro da requisição é um alerta de certificado vindo do servidor. */
export function isCertificateAlert(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && CERT_ALERT.test(code);
}

/**
 * Dá o estado: resposta abaixo de 500 está no ar (lenta acima de `NFSE_SLOW_MS`),
 * e um alerta de certificado também, porque o servidor respondeu.
 */
export function classifyNfse(id: string, r: NfseProbeResult): NfseSample {
  const base = {
    id,
    httpStatus: r.httpStatus,
    handshakeMs: r.handshakeMs,
    responseMs: r.responseMs,
  };
  if (r.httpStatus === null && r.tlsAlert) {
    if (r.responseMs !== null && r.responseMs > NFSE_SLOW_MS) {
      return { ...base, status: 'slow', detail: `handshake recusado em ${r.responseMs} ms` };
    }
    return { ...base, status: 'online', detail: NFSE_MTLS_DETAIL };
  }
  if (r.httpStatus === null) {
    return {
      ...base,
      status: 'offline',
      detail: r.error ?? 'sem resposta',
      ...(r.connected === false ? { noConnection: true } : {}),
    };
  }
  if (r.httpStatus >= 500) {
    return { ...base, status: 'offline', detail: `o servidor respondeu HTTP ${r.httpStatus}` };
  }
  if (r.responseMs !== null && r.responseMs > NFSE_SLOW_MS) {
    return { ...base, status: 'slow', detail: `resposta em ${r.responseMs} ms` };
  }
  return { ...base, status: 'online' };
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const code = (err as { code?: string }).code;
  return code ? `${code} ${err.message}`.slice(0, 160) : err.message.slice(0, 160);
}

/**
 * Um GET na página, cronometrado a partir da conexão TCP aberta (DNS e novas
 * tentativas de conexão ficam de fora, como na latência dos autorizadores).
 */
export function probeNfseUrl(url: string, timeoutMs = NFSE_TIMEOUT_MS): Promise<NfseProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    let start: number | null = null;
    let handshakeMs: number | null = null;
    const elapsed = (): number | null =>
      start === null ? null : Math.max(0, Math.round(performance.now() - start));
    const done = (r: Omit<NfseProbeResult, 'connected'>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.destroy();
      resolve({ ...r, connected: start !== null });
    };
    const req = https.get(
      url,
      {
        // Algumas páginas do governo servem cadeias incompletas; nada é enviado.
        rejectUnauthorized: false,
        headers: {
          'user-agent': 'monitor-sefaz-collector (+https://github.com/felipesauer/monitor-sefaz)',
          accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
        },
      },
      (res) => {
        const responseMs = elapsed();
        res.resume();
        done({ httpStatus: res.statusCode ?? null, handshakeMs, responseMs });
      }
    );
    req.on('socket', (socket) => {
      socket.once('connect', () => {
        start = performance.now();
      });
      socket.once('secureConnect', () => {
        handshakeMs = elapsed();
      });
    });
    req.on('error', (err) =>
      done(
        isCertificateAlert(err)
          ? { httpStatus: null, handshakeMs, responseMs: elapsed(), tlsAlert: true }
          : { httpStatus: null, handshakeMs, responseMs: null, error: describe(err) }
      )
    );
    const timer = setTimeout(
      () =>
        done({
          httpStatus: null,
          handshakeMs,
          responseMs: null,
          error: `sem resposta em ${Math.round(timeoutMs / 1000)} s`,
        }),
      timeoutMs
    );
    timer.unref();
  });
}

/** Mede todas as APIs ao mesmo tempo (são poucas) e dá o estado de cada uma. */
export async function checkNfse(
  apis: readonly NfseApi[] = NFSE_APIS,
  probe: (url: string) => Promise<NfseProbeResult> = (u) => probeNfseUrl(u)
): Promise<NfseSample[]> {
  return Promise.all(
    apis.map(async (api) => {
      const r = await probe(api.url).catch((err): NfseProbeResult => ({
        httpStatus: null,
        handshakeMs: null,
        responseMs: null,
        error: describe(err),
      }));
      return classifyNfse(api.id, r);
    })
  );
}

/** O que o site diz de uma API sem leitura na rodada. */
export const NFSE_UNREAD_DETAIL =
  'a coleta não conseguiu conectar, mas uma sonda no Brasil alcançou o servidor';
/**
 * O que a sonda de confirmação devolve: por servidor (`host:porta`), se ela abriu a
 * conexão. A coleta do site usa a Globalping, cujo resultado tem este formato.
 */
export interface NfseReachResult {
  readonly measures: readonly { readonly host: string; readonly outcome: 'ok' | 'failed' }[];
  readonly reason?: string;
}

/** Pergunta a uma sonda no Brasil se ela abre a conexão com cada servidor. */
export type NfseReach = (hostKeys: readonly string[]) => Promise<NfseReachResult>;

/**
 * Confere, por uma sonda no Brasil, as APIs que falharam sem abrir a conexão: às
 * vezes a máquina do Actions não tem rota para a rede federal, e as quatro saem
 * "fora" sem estarem. Se a sonda alcança o servidor, a API fica sem leitura na
 * rodada; se também falha, ou não está disponível, vale a queda. Sem falha de
 * conexão, a sonda não é chamada. `note` é a linha de log da conferência.
 */
export async function confirmNfse(
  samples: readonly NfseSample[],
  reach: NfseReach | null,
  apis: readonly NfseApi[] = NFSE_APIS
): Promise<{ samples: NfseSample[]; note: string | null }> {
  const hosts = new Map<string, string>();
  for (const s of samples) {
    const api = s.noConnection ? apis.find((a) => a.id === s.id) : undefined;
    if (api) hosts.set(s.id, nfseHostKey(api.url));
  }
  if (!reach || !hosts.size) return { samples: [...samples], note: null };
  const result = await reach([...new Set(hosts.values())]).catch((err): NfseReachResult => ({
    measures: [],
    reason: describe(err),
  }));
  const reached = new Set(result.measures.filter((m) => m.outcome === 'ok').map((m) => m.host));
  const isUnread = (id: string): boolean => reached.has(hosts.get(id) ?? '');
  const ids = [...hosts.keys()];
  return {
    samples: samples.map((s) =>
      isUnread(s.id) ? { ...s, unread: true, detail: NFSE_UNREAD_DETAIL } : s
    ),
    note:
      `NFS-e Nacional: sem conexão com ${ids.join(', ')}; a sonda no Brasil ` +
      (reached.size ? `alcançou ${ids.filter(isUnread).join(', ')}` : 'não alcançou nenhuma') +
      (result.reason ? ` (${result.reason})` : ''),
  };
}

/**
 * A janela de 7 dias guardada no cache do Actions (`nfse-window.json`): por
 * rodada, a hora e, por API, o estado (`o`, `s`, `x`) e o tempo de resposta.
 */
export interface NfseWindowFile {
  /** v2: o alerta de certificado passou a contar como no ar (o ADN pede mTLS). */
  v: 2;
  rounds: {
    at: string;
    s: Record<string, string>;
    ms: Record<string, number | null>;
    /** O motivo, só das APIs fora do ar na rodada (arquivos antigos não têm). */
    d?: Record<string, string>;
  }[];
  /**
   * O começo da queda que atravessa a borda da janela, por API: as rodadas em que ela
   * começou já saíram, e sem isto ela pareceria começar na rodada mais antiga que ficou.
   */
  began?: Record<string, { at: string; d?: string }>;
}

const CODE: Record<NfseStatus, string> = { online: 'o', slow: 's', offline: 'x' };
const STATUS: Record<string, NfseStatus> = { o: 'online', s: 'slow', x: 'offline' };

export function parseNfseWindow(raw: unknown): NfseWindowFile {
  const empty: NfseWindowFile = { v: 2, rounds: [] };
  if (!raw || typeof raw !== 'object') return empty;
  const file = raw as Partial<NfseWindowFile>;
  if (file.v !== 2 || !Array.isArray(file.rounds)) return empty;
  const rounds = file.rounds.filter(
    (r) =>
      r &&
      typeof r.at === 'string' &&
      Number.isFinite(Date.parse(r.at)) &&
      r.s &&
      typeof r.s === 'object' &&
      r.ms &&
      typeof r.ms === 'object'
  );
  const began = Object.fromEntries(
    Object.entries(file.began ?? {}).filter(([, b]) => Number.isFinite(Date.parse(b?.at)))
  );
  return { v: 2, rounds, ...(Object.keys(began).length ? { began } : {}) };
}

/**
 * Acrescenta a rodada e descarta o que passou de 7 dias. A API sem leitura não
 * entra na rodada.
 */
export function recordNfse(
  file: NfseWindowFile,
  at: string,
  samples: readonly NfseSample[],
  windowMs = NFSE_WINDOW_MS
): NfseWindowFile {
  const cutoff = Date.parse(at) - windowMs;
  const all = file.rounds.filter((r) => r.at !== at);
  const read = samples.filter((x) => !x.unread);
  const down = read.filter((x) => x.status === 'offline' && x.detail);
  all.push({
    at,
    s: Object.fromEntries(read.map((x) => [x.id, CODE[x.status]])),
    ms: Object.fromEntries(read.map((x) => [x.id, x.status === 'offline' ? null : x.responseMs])),
    ...(down.length ? { d: Object.fromEntries(down.map((x) => [x.id, x.detail!])) } : {}),
  });
  all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const rounds = all.filter((r) => Date.parse(r.at) >= cutoff);
  const edge = Date.parse(rounds[0]?.at ?? at);
  const began = nfseIncidents({ ...file, rounds: all })
    .filter((x) => Date.parse(x.start) < edge && (x.end === null || Date.parse(x.end) > edge))
    .map((x) => [x.id, { at: x.start, ...(x.detail ? { d: x.detail } : {}) }]);
  return { v: 2, rounds, ...(began.length ? { began: Object.fromEntries(began) } : {}) };
}

/** Pior estado do intervalo: uma queda dentro dos 15 min aparece no resumo. */
function worst(codes: string[]): string {
  if (!codes.length) return '-';
  if (codes.includes('x')) return 'x';
  if (codes.includes('s')) return 's';
  return 'o';
}

function uptime(rounds: NfseWindowFile['rounds'], id: string, from: number): number | null {
  const codes = rounds.filter((r) => Date.parse(r.at) >= from && r.s[id]).map((r) => r.s[id]!);
  if (!codes.length) return null;
  return Math.round((codes.filter((c) => c !== 'x').length / codes.length) * 10_000) / 10_000;
}

/** Desde quando a API está do mesmo lado (no ar ou fora), olhando a janela. */
function since({ rounds, began }: NfseWindowFile, id: string): string | null {
  const own = rounds.filter((r) => r.s[id]);
  const last = own[own.length - 1];
  if (!last) return null;
  const down = last.s[id] === 'x';
  let first = last;
  for (let i = own.length - 1; i >= 0; i -= 1) {
    if ((own[i]!.s[id] === 'x') !== down) break;
    first = own[i]!;
  }
  return (down && first === own[0] && began?.[id]?.at) || first.at;
}

/**
 * O estado da última leitura, para a API sem leitura na rodada: o site de antes do
 * campo `unread`, ainda aberto num navegador, segue mostrando esse estado.
 */
function lastStatus(rounds: NfseWindowFile['rounds'], id: string): NfseStatus {
  for (let i = rounds.length - 1; i >= 0; i -= 1) {
    const status = STATUS[rounds[i]!.s[id] ?? ''];
    if (status) return status;
  }
  return 'offline';
}

/**
 * Quantas rodadas seguidas fora do ar fazem uma queda. Uma rodada só costuma ser
 * a rede de quem mede (já vimos as quatro APIs "fora" juntas numa rodada e no ar
 * na seguinte); duas, com a coleta a cada 5 min, são uns 10 minutos fora.
 */
export const NFSE_CONFIRM_ROUNDS = 2;

/**
 * Até quanto tempo entre duas rodadas elas ainda são "seguidas". Com a coleta parada no meio,
 * duas falhas isoladas, horas uma da outra, não confirmam uma queda.
 */
export const NFSE_CONFIRM_GAP_MS = 15 * 60_000;

/** As APIs que contam para alerta e feed: as de produção. A restrita é de testes. */
function productionApis(apis: readonly NfseApi[]): NfseApi[] {
  return apis.filter((a) => a.environment === 'producao');
}

/**
 * As quedas das APIs de produção na janela: trechos de `confirmRounds` rodadas
 * seguidas ou mais fora do ar. O fim é a primeira rodada de volta; `null`, se
 * a última rodada ainda está fora. Uma rodada sem leitura não encerra a queda que
 * já vale, mas interrompe a contagem de uma que ainda não vale: nela a sonda
 * alcançou o servidor. Um intervalo maior que `NFSE_CONFIRM_GAP_MS` também a interrompe.
 * Da mais nova à mais antiga.
 */
export function nfseIncidents(
  window: NfseWindowFile,
  apis: readonly NfseApi[] = NFSE_APIS,
  confirmRounds = NFSE_CONFIRM_ROUNDS
): NfseIncident[] {
  const out: NfseIncident[] = [];
  for (const api of productionApis(apis)) {
    const began = window.began?.[api.id];
    let first: { at: string; detail?: string } | null = began
      ? { at: began.at, detail: began.d }
      : null;
    let count = began ? confirmRounds : 0;
    let lastDown = NaN;
    const close = (end: string | null): void => {
      if (first && count >= confirmRounds) {
        const { detail } = first;
        out.push({
          id: api.id,
          name: api.name,
          start: first.at,
          end,
          ...(detail ? { detail } : {}),
        });
      }
      first = null;
      count = 0;
    };
    for (const r of window.rounds) {
      const code = r.s[api.id];
      if (code === 'x') {
        const at = Date.parse(r.at);
        if (count < confirmRounds && at - lastDown > NFSE_CONFIRM_GAP_MS) close(r.at);
        first ??= { at: r.at, detail: r.d?.[api.id] };
        count += 1;
        lastDown = at;
      } else if (code || count < confirmRounds) {
        close(r.at);
      }
    }
    close(null);
  }
  return out.sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
}

/**
 * Os avisos da rodada, comparando a janela de antes com a de agora: uma queda
 * que passou a valer (NFSE_DOWN) e uma que terminou (NFSE_RECOVERED). Como a
 * queda só vale na segunda rodada fora, o aviso chega uns 5 minutos depois do
 * começo, e diz desde quando.
 */
export function nfseEvents(
  previous: NfseWindowFile,
  next: NfseWindowFile,
  occurredAt: string,
  apis: readonly NfseApi[] = NFSE_APIS
): NfseEvent[] {
  const ongoing = (w: NfseWindowFile): Map<string, NfseIncident> =>
    new Map(
      nfseIncidents(w, apis)
        .filter((x) => x.end === null)
        .map((x) => [x.id, x])
    );
  const before = ongoing(previous);
  const now = ongoing(next);
  const all = nfseIncidents(next, apis);
  const events: NfseEvent[] = [];
  for (const api of productionApis(apis)) {
    const was = before.get(api.id);
    const is = now.get(api.id);
    if (is && !was) {
      events.push({
        type: 'NFSE_DOWN',
        serviceId: `NFSe:${api.id}`,
        occurredAt,
        payload: {
          api: api.id,
          name: api.name,
          since: is.start,
          ...(is.detail ? { detail: is.detail } : {}),
        },
      });
    } else if (was && !is) {
      const ended = all.find((x) => x.id === api.id && x.start === was.start);
      const until = ended?.end ?? occurredAt;
      events.push({
        type: 'NFSE_RECOVERED',
        serviceId: `NFSe:${api.id}`,
        occurredAt,
        payload: {
          api: api.id,
          name: api.name,
          since: was.start,
          until,
          minutes: Math.max(0, Math.round((Date.parse(until) - Date.parse(was.start)) / 60_000)),
        },
      });
    }
  }
  return events;
}

/**
 * O estado de agora de cada API, pelo `serviceId` dos avisos: `DOWN` só com uma queda que já
 * vale. Serve para saber se um aviso que não foi entregue ainda diz a verdade.
 */
export function nfseStates(
  window: NfseWindowFile,
  apis: readonly NfseApi[] = NFSE_APIS
): Record<string, 'DOWN' | 'OPERATIONAL'> {
  const out = new Set(
    nfseIncidents(window, apis)
      .filter((x) => x.end === null)
      .map((x) => x.id)
  );
  return Object.fromEntries(
    productionApis(apis).map((a) => [`NFSe:${a.id}`, out.has(a.id) ? 'DOWN' : 'OPERATIONAL'])
  );
}

/** O arquivo publicado: a rodada de agora e o resumo das últimas 24 h e 7 dias. */
export function nfseFile(
  window: NfseWindowFile,
  samples: readonly NfseSample[],
  measuredAt: string,
  apis: readonly NfseApi[] = NFSE_APIS,
  stepMinutes = NFSE_STEP_MINUTES
): NfseFile {
  const stepMs = stepMinutes * 60_000;
  const end = Math.floor(Date.parse(measuredAt) / stepMs) * stepMs + stepMs;
  const start = end - DAY_MS;
  const steps = DAY_MS / stepMs;
  const now = Date.parse(measuredAt);
  const byId = new Map(samples.map((s) => [s.id, s]));
  const services: NfseService[] = [];
  for (const api of apis) {
    const sample = byId.get(api.id);
    if (!sample) continue;
    const buckets = Array.from({ length: steps }, () => ({
      codes: [] as string[],
      ms: [] as number[],
    }));
    for (const r of window.rounds) {
      const t = Date.parse(r.at);
      const i = Math.floor((t - start) / stepMs);
      if (i < 0 || i >= steps || !r.s[api.id]) continue;
      buckets[i]!.codes.push(r.s[api.id]!);
      const ms = r.ms[api.id];
      if (typeof ms === 'number' && Number.isFinite(ms) && ms >= 0) buckets[i]!.ms.push(ms);
    }
    services.push({
      id: api.id,
      name: api.name,
      role: api.role,
      environment: api.environment,
      url: api.url,
      status: sample.unread ? lastStatus(window.rounds, api.id) : sample.status,
      ...(sample.unread ? { unread: true } : {}),
      httpStatus: sample.httpStatus,
      handshakeMs: sample.handshakeMs,
      responseMs: sample.responseMs,
      ...(sample.detail ? { detail: sample.detail } : {}),
      since: since(window, api.id),
      uptime24h: uptime(window.rounds, api.id, now - DAY_MS),
      uptime7d: uptime(window.rounds, api.id, now - NFSE_WINDOW_MS),
      strip: buckets.map((b) => worst(b.codes)).join(''),
      latency: buckets.map((b) => medianMs(b.ms)),
    });
  }
  return {
    v: 1,
    measuredAt,
    start: new Date(start).toISOString(),
    stepMinutes,
    services,
    incidents: nfseIncidents(window, apis),
  };
}

/** Linha de log da rodada. */
export function describeNfse(samples: readonly NfseSample[]): string {
  return (
    'NFS-e Nacional: ' +
    samples
      .map(
        (s) =>
          `${s.id} ${s.unread ? 'sem leitura' : s.status}` +
          (s.httpStatus !== null ? ` HTTP ${s.httpStatus}` : '') +
          (s.responseMs !== null ? ` ${s.responseMs} ms` : '') +
          (s.detail && s.status === 'offline' && !s.unread ? ` (${s.detail})` : '')
      )
      .join(' · ')
  );
}
