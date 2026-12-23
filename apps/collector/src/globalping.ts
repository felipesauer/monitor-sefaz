/**
 * Medida de São Paulo para os servidores que recusam a Cloudflare, pela rede
 * aberta de sondas da Globalping (https://globalping.io). O Worker de teste sai
 * de IPs da Cloudflare, e alguns servidores (os do MS, o www.sefaz.mt, o
 * sefazvirtual) aceitam a conexão TCP mas nunca respondem ao ClientHello vindo
 * dali. Para esses, a coleta pede a uma sonda Globalping no Brasil um HEAD em
 * HTTPS e usa os tempos que ela devolve: conexão TCP e handshake TLS completo.
 *
 * Alguns servidores (os do AM, GO e MT, e às vezes o MG e o PR) pedem
 * certificado de cliente e cortam o TLS da sonda com um alerta. Para esses, a
 * sonda faz um ping TCP na porta 443: só o tempo da conexão, que a coleta
 * converte no tempo até o 1º byte na proporção dos outros servidores
 * (`estimateFromConnect`). Um servidor que recusou o TLS fica medido só pela
 * conexão por um dia; depois a sonda tenta o HTTPS de novo.
 *
 * Sem conta, a API aceita 250 testes por hora a partir do mesmo IP; com
 * `GLOBALPING_TOKEN`, o limite sobe. Cada chamada (a da latência) pede no máximo
 * `GLOBALPING_MAX_HOSTS` testes, um por servidor, e qualquer falha da API só
 * deixa esses servidores como estavam (estimados pela conexão, ou sem resposta).
 */

export const GLOBALPING_API = 'https://api.globalping.io/v1';
/**
 * Teto de testes por chamada: com uma coleta a cada 5 min, 12 × 12 = 144 testes/h.
 * A confirmação da NFS-e (`confirmNfse`) soma no pior caso 4 por rodada, 48 por
 * hora: 192 no total, abaixo dos 250 do limite anônimo.
 */
export const GLOBALPING_MAX_HOSTS = 12;
/** Como os números de uma sonda Globalping entram no relatório do Worker. */
export const GLOBALPING_METHOD = 'globalping-http-v1';

export interface GlobalpingMeasure {
  readonly host: string;
  /** `tcp`: só a conexão, por ping TCP na porta do servidor; ausente: HTTPS completo. */
  readonly kind?: 'tcp';
  /** Só a conexão TCP, em ms. */
  readonly connectMs: number | null;
  /** Conexão TCP mais o handshake TLS completo, em ms. */
  readonly firstByteMs: number | null;
  readonly outcome: 'ok' | 'failed';
  /** Cidade e rede da sonda, ou o motivo da falha. */
  readonly detail: string;
}

export type GlobalpingResult =
  | { readonly measures: readonly GlobalpingMeasure[]; readonly reason?: undefined }
  | { readonly measures: readonly GlobalpingMeasure[]; readonly reason: string };

export interface GlobalpingOptions {
  readonly fetchImpl?: typeof fetch;
  readonly token?: string;
  /** Prazo total da rodada, criação e espera juntas. */
  readonly timeoutMs?: number;
  /** Intervalo entre as consultas do resultado (a API pede no mínimo 500 ms). */
  readonly pollMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** Servidores que já recusaram o TLS da sonda: medidos direto por ping TCP. */
  readonly tcpHosts?: ReadonlySet<string>;
}

interface TimingsJson {
  readonly tcp?: unknown;
  readonly tls?: unknown;
}

interface PingStatsJson {
  readonly min?: unknown;
  readonly avg?: unknown;
  readonly loss?: unknown;
}

interface ResultItemJson {
  readonly probe?: {
    readonly city?: unknown;
    readonly country?: unknown;
    readonly network?: unknown;
  };
  readonly result?: {
    readonly status?: unknown;
    /** HTTP: um objeto com `tcp` e `tls`; ping: uma lista com o `rtt` de cada pacote. */
    readonly timings?: TimingsJson | readonly { readonly rtt?: unknown }[] | null;
    readonly stats?: PingStatsJson | null;
    readonly rawOutput?: unknown;
  };
}

interface MeasurementJson {
  readonly status?: unknown;
  readonly results?: readonly ResultItemJson[];
}

/** `host:443` (a chave do relatório do Worker) para o nome que a sonda testa. */
export function hostName(hostKey: string): string {
  return hostKey.replace(/:\d+$/, '');
}

function ms(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function probeName(item: ResultItemJson | undefined): string {
  const where = [text(item?.probe?.city), text(item?.probe?.network)].filter(Boolean);
  return where.length ? `${where[0]}${where[1] ? ` (${where[1]})` : ''}` : 'sonda no Brasil';
}

function failureWhy(result: ResultItemJson['result']): string {
  return (
    text(result?.rawOutput).slice(0, 120) ||
    (result ? `status ${text(result.status) || '?'}` : 'sem sonda no Brasil')
  );
}

/**
 * O servidor cortou o TLS da sonda com um alerta (em geral por pedir
 * certificado de cliente): a conexão TCP chegou lá, então um ping TCP mede.
 */
export function isTlsRefusal(detail: string): boolean {
  return /tls alert|handshake failure|bad certificate|certificate unknown|certificate required/i.test(
    detail
  );
}

/** Lê o resultado de uma medição HTTPS terminada, sem confiar no formato. */
export function measureFromJson(hostKey: string, json: MeasurementJson): GlobalpingMeasure {
  const item = json.results?.[0];
  const result = item?.result;
  const probe = probeName(item);
  const timings = Array.isArray(result?.timings) ? undefined : (result?.timings as TimingsJson);
  const connectMs = ms(timings?.tcp);
  const tlsMs = ms(timings?.tls);
  const firstByteMs = connectMs !== null && tlsMs !== null ? connectMs + tlsMs : null;
  if (firstByteMs !== null) {
    return { host: hostKey, connectMs, firstByteMs, outcome: 'ok', detail: `Globalping, ${probe}` };
  }
  return {
    host: hostKey,
    connectMs,
    firstByteMs: null,
    outcome: 'failed',
    detail: `Globalping, ${probe}: ${failureWhy(result)}`,
  };
}

/**
 * Lê o resultado de um ping TCP terminado: a mediana dos pacotes que voltaram
 * (ou a média das estatísticas), que é o tempo de abrir a conexão.
 */
export function measureFromPingJson(hostKey: string, json: MeasurementJson): GlobalpingMeasure {
  const item = json.results?.[0];
  const result = item?.result;
  const probe = probeName(item);
  const rtts = (Array.isArray(result?.timings) ? result.timings : [])
    .map((t: { readonly rtt?: unknown }) => ms(t?.rtt))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const connectMs = rtts.length ? rtts[Math.floor(rtts.length / 2)]! : ms(result?.stats?.avg);
  if (connectMs !== null && connectMs > 0) {
    return {
      host: hostKey,
      kind: 'tcp',
      connectMs,
      firstByteMs: null,
      outcome: 'ok',
      detail: `Globalping, ${probe}, só a conexão TCP (o servidor pede certificado de cliente)`,
    };
  }
  return {
    host: hostKey,
    kind: 'tcp',
    connectMs: null,
    firstByteMs: null,
    outcome: 'failed',
    detail: `Globalping, ${probe}, ping TCP: ${failureWhy(result)}`,
  };
}

/** O pedido de medição: HTTPS com HEAD, ou ping TCP na mesma porta. */
export function measurementRequest(hostKey: string, kind: 'http' | 'tcp'): object {
  const port = Number(/:(\d+)$/.exec(hostKey)?.[1] ?? 443);
  const base = {
    target: hostName(hostKey),
    inProgressUpdates: false,
    locations: [{ country: 'BR', limit: 1 }],
  };
  return kind === 'tcp'
    ? { ...base, type: 'ping', measurementOptions: { protocol: 'TCP', port, packets: 3 } }
    : {
        ...base,
        type: 'http',
        measurementOptions: { protocol: 'HTTPS', port, request: { method: 'HEAD', path: '/' } },
      };
}

/**
 * Pede uma medição por servidor a uma sonda no Brasil e espera as respostas
 * até o prazo: HTTPS completo, ou ping TCP para os de `tcpHosts`. Quem recusar
 * o TLS nesta rodada ganha um ping TCP logo em seguida, se ainda couber no
 * teto. Os servidores sem resposta no prazo ficam de fora; a API fora do ar ou
 * no limite de testes devolve o que já tinha e o motivo.
 */
export async function measureFromBrazil(
  hostKeys: readonly string[],
  options: GlobalpingOptions = {}
): Promise<GlobalpingResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((t: number) => new Promise<void>((r) => setTimeout(r, t)));
  const now = options.now ?? Date.now;
  const deadline = now() + (options.timeoutMs ?? 60_000);
  const pollMs = Math.max(500, options.pollMs ?? 1000);
  const tcpHosts = options.tcpHosts ?? new Set<string>();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'monitor-sefaz-collector (+https://github.com/felipesauer/monitor-sefaz)',
  };
  if (options.token?.trim()) headers.authorization = `Bearer ${options.token.trim()}`;

  let reason: string | undefined;
  let created = 0;
  let stopped = false;
  const pending = new Map<string, { id: string; kind: 'http' | 'tcp' }>();

  async function create(hostKey: string, kind: 'http' | 'tcp'): Promise<void> {
    if (stopped || created >= GLOBALPING_MAX_HOSTS) return;
    created += 1;
    try {
      const res = await fetchImpl(`${GLOBALPING_API}/measurements`, {
        method: 'POST',
        headers,
        body: JSON.stringify(measurementRequest(hostKey, kind)),
        signal: AbortSignal.timeout(Math.max(1000, deadline - now())),
      });
      if (!res.ok) {
        const body = text(await res.text().catch(() => '')).slice(0, 160);
        reason = `criar a medição respondeu HTTP ${res.status} ${body}`.trim();
        // No limite de testes ou com a API recusando, os próximos também falham.
        if (res.status === 429 || res.status === 403 || res.status >= 500) stopped = true;
        return;
      }
      const id = text(((await res.json()) as { id?: unknown }).id);
      if (id) pending.set(hostKey, { id, kind });
    } catch (err) {
      reason = `criar a medição: ${err instanceof Error ? err.message : String(err)}`;
      stopped = true;
    }
  }

  const measures: GlobalpingMeasure[] = [];
  async function wait(): Promise<void> {
    while (pending.size && now() < deadline) {
      await sleep(pollMs);
      for (const [hostKey, { id, kind }] of [...pending]) {
        try {
          const res = await fetchImpl(`${GLOBALPING_API}/measurements/${encodeURIComponent(id)}`, {
            headers: { 'user-agent': headers['user-agent']! },
            signal: AbortSignal.timeout(Math.max(1000, deadline - now())),
          });
          if (!res.ok) continue;
          const json = (await res.json()) as MeasurementJson;
          if (json.status !== 'finished') continue;
          measures.push(
            kind === 'tcp' ? measureFromPingJson(hostKey, json) : measureFromJson(hostKey, json)
          );
          pending.delete(hostKey);
        } catch {
          // Tenta de novo na próxima volta, até o prazo.
        }
      }
    }
  }

  for (const hostKey of hostKeys) await create(hostKey, tcpHosts.has(hostKey) ? 'tcp' : 'http');
  await wait();
  // Quem cortou o TLS agora: um ping TCP ainda nesta rodada, se couber.
  const refused = measures.filter(
    (m) => !m.kind && m.outcome === 'failed' && isTlsRefusal(m.detail)
  );
  for (const m of refused) await create(m.host, 'tcp');
  await wait();

  if (pending.size) {
    reason = `${pending.size} medição(ões) sem resultado no prazo` + (reason ? `; ${reason}` : '');
  }
  return reason ? { measures, reason } : { measures };
}

/**
 * Memória das últimas medidas da Globalping, de uma coleta para a outra
 * (`globalping-memory.json`). Com mais servidores sem resposta do que cabe numa
 * rodada, a coleta mede um pedaço por vez, começando pelos que estão há mais
 * tempo sem medida, e reaproveita por `GLOBALPING_REUSE_MS` o que mediu nas
 * rodadas anteriores. Assim todos entram no rodízio e nenhum some do site entre
 * uma medida e outra.
 */
export interface GlobalpingMemoryEntry {
  /** Quando a sonda mediu (ISO 8601). */
  readonly at: string;
  readonly connectMs: number | null;
  readonly firstByteMs: number | null;
  readonly outcome: 'ok' | 'failed';
  readonly detail: string;
  /** `tcp`: a última medida foi um ping TCP (o servidor recusou o TLS da sonda). */
  readonly kind?: 'tcp';
  /** Desde quando o servidor é medido só pela conexão (ISO 8601). */
  readonly tcpSince?: string;
}

export interface GlobalpingMemory {
  readonly v: 1;
  readonly hosts: Readonly<Record<string, GlobalpingMemoryEntry>>;
}

/** Quanto tempo uma medida da Globalping vale nas rodadas seguintes. */
export const GLOBALPING_REUSE_MS = 30 * 60_000;
/** Servidores que saíram da lista de sem resposta saem da memória depois disto. */
const GLOBALPING_FORGET_MS = 24 * 3_600_000;
/** Quanto tempo um servidor que recusou o TLS fica só no ping TCP antes de a sonda tentar o HTTPS de novo. */
export const GLOBALPING_TCP_RETRY_MS = 24 * 3_600_000;

export function emptyGlobalpingMemory(): GlobalpingMemory {
  return { v: 1, hosts: {} };
}

/** Lê o arquivo sem confiar nele: entradas fora do formato são descartadas. */
export function parseGlobalpingMemory(raw: unknown): GlobalpingMemory {
  if (!raw || typeof raw !== 'object') return emptyGlobalpingMemory();
  const file = raw as { v?: unknown; hosts?: unknown };
  if (file.v !== 1 || !file.hosts || typeof file.hosts !== 'object') return emptyGlobalpingMemory();
  const hosts: Record<string, GlobalpingMemoryEntry> = {};
  for (const [host, value] of Object.entries(file.hosts as Record<string, unknown>)) {
    const e = value as Partial<GlobalpingMemoryEntry> | null;
    if (
      !e ||
      typeof e.at !== 'string' ||
      Number.isNaN(Date.parse(e.at)) ||
      (e.outcome !== 'ok' && e.outcome !== 'failed') ||
      typeof e.detail !== 'string'
    ) {
      continue;
    }
    const tcpSince =
      e.kind === 'tcp' && typeof e.tcpSince === 'string' && !Number.isNaN(Date.parse(e.tcpSince))
        ? e.tcpSince
        : null;
    hosts[host] = {
      at: e.at,
      connectMs: ms(e.connectMs),
      firstByteMs: ms(e.firstByteMs),
      outcome: e.outcome,
      detail: e.detail,
      ...(tcpSince ? { kind: 'tcp' as const, tcpSince } : {}),
    };
  }
  return { v: 1, hosts };
}

/**
 * Os servidores desta rodada que vão direto ao ping TCP: os que recusaram o
 * TLS da sonda na última medida HTTPS, ou que estão no ping TCP há menos de
 * `GLOBALPING_TCP_RETRY_MS` (depois disso, a sonda tenta o HTTPS de novo).
 */
export function globalpingTcpHosts(
  memory: GlobalpingMemory,
  hosts: readonly string[],
  now: number,
  retryMs: number = GLOBALPING_TCP_RETRY_MS
): Set<string> {
  const out = new Set<string>();
  for (const host of hosts) {
    const e = memory.hosts[host];
    if (!e) continue;
    if (e.kind === 'tcp' && e.tcpSince && now - Date.parse(e.tcpSince) < retryMs) out.add(host);
    else if (!e.kind && e.outcome === 'failed' && isTlsRefusal(e.detail)) out.add(host);
  }
  return out;
}

/**
 * Os servidores desta rodada: primeiro os que a sonda nunca mediu, depois os
 * medidos há mais tempo, no máximo `max`.
 */
export function pickGlobalpingHosts(
  missing: readonly string[],
  memory: GlobalpingMemory,
  max: number = GLOBALPING_MAX_HOSTS
): string[] {
  const at = (host: string) => {
    const entry = memory.hosts[host];
    return entry ? Date.parse(entry.at) : Number.NEGATIVE_INFINITY;
  };
  return [...missing].sort((a, b) => at(a) - at(b) || a.localeCompare(b)).slice(0, max);
}

/** Guarda as medidas desta rodada e esquece quem não é medido há um dia. */
export function rememberGlobalping(
  memory: GlobalpingMemory,
  measures: readonly GlobalpingMeasure[],
  at: string
): GlobalpingMemory {
  const cutoff = Date.parse(at) - GLOBALPING_FORGET_MS;
  const hosts: Record<string, GlobalpingMemoryEntry> = Object.fromEntries(
    Object.entries(memory.hosts).filter(([, e]) => Date.parse(e.at) >= cutoff)
  );
  for (const m of measures) {
    const before = hosts[m.host];
    hosts[m.host] = {
      at,
      connectMs: m.connectMs,
      firstByteMs: m.firstByteMs,
      outcome: m.outcome,
      detail: m.detail,
      ...(m.kind === 'tcp'
        ? { kind: 'tcp' as const, tcpSince: (before?.kind === 'tcp' && before.tcpSince) || at }
        : {}),
    };
  }
  return { v: 1, hosts };
}

/**
 * As medidas boas de `hosts` que ainda valem em `now`: as desta rodada e as das
 * anteriores dentro de `reuseMs`. As de rodadas anteriores dizem no detalhe
 * de quando são. Um ping TCP vale pela conexão, sem o 1º byte.
 */
export function recentGlobalping(
  memory: GlobalpingMemory,
  hosts: readonly string[],
  now: number,
  reuseMs: number = GLOBALPING_REUSE_MS
): GlobalpingMeasure[] {
  const out: GlobalpingMeasure[] = [];
  for (const host of hosts) {
    const e = memory.hosts[host];
    if (!e || e.outcome !== 'ok') continue;
    if (e.kind === 'tcp' ? e.connectMs === null : e.firstByteMs === null) continue;
    const age = now - Date.parse(e.at);
    if (age < 0 || age > reuseMs) continue;
    const minutes = Math.round(age / 60_000);
    out.push({
      host,
      ...(e.kind === 'tcp' ? { kind: 'tcp' as const } : {}),
      connectMs: e.connectMs,
      firstByteMs: e.firstByteMs,
      outcome: 'ok',
      detail: minutes > 0 ? `${e.detail}, há ${minutes} min` : e.detail,
    });
  }
  return out;
}
