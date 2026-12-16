/**
 * Medida de São Paulo para os servidores que recusam a Cloudflare, pela rede
 * aberta de sondas da Globalping (https://globalping.io). O Worker de teste sai
 * de IPs da Cloudflare, e alguns servidores (os do MS, o www.sefaz.mt, o
 * sefazvirtual) aceitam a conexão TCP mas nunca respondem ao ClientHello vindo
 * dali. Para esses, a coleta pede a uma sonda Globalping no Brasil um HEAD em
 * HTTPS e usa os tempos que ela devolve: conexão TCP e handshake TLS completo.
 *
 * Sem conta, a API aceita 250 testes por hora a partir do mesmo IP; com
 * `GLOBALPING_TOKEN`, o limite sobe. Uma rodada da coleta pede no máximo
 * `GLOBALPING_MAX_HOSTS` testes, um por servidor, e qualquer falha da API só
 * deixa esses servidores como estavam (estimados pela conexão, ou sem resposta).
 */

export const GLOBALPING_API = 'https://api.globalping.io/v1';
/** Teto de servidores por rodada: com uma coleta a cada 5 min, 12 × 12 = 144 testes/h. */
export const GLOBALPING_MAX_HOSTS = 12;
/** Como os números de uma sonda Globalping entram no relatório do Worker. */
export const GLOBALPING_METHOD = 'globalping-http-v1';

export interface GlobalpingMeasure {
  readonly host: string;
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
}

interface TimingsJson {
  readonly tcp?: unknown;
  readonly tls?: unknown;
}

interface ResultItemJson {
  readonly probe?: {
    readonly city?: unknown;
    readonly country?: unknown;
    readonly network?: unknown;
  };
  readonly result?: {
    readonly status?: unknown;
    readonly timings?: TimingsJson | null;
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

/** Lê o resultado de uma medição terminada, sem confiar no formato. */
export function measureFromJson(hostKey: string, json: MeasurementJson): GlobalpingMeasure {
  const item = json.results?.[0];
  const result = item?.result;
  const where = [text(item?.probe?.city), text(item?.probe?.network)].filter(Boolean);
  const probe = where.length ? `${where[0]}${where[1] ? ` (${where[1]})` : ''}` : 'sonda no Brasil';
  const connectMs = ms(result?.timings?.tcp);
  const tlsMs = ms(result?.timings?.tls);
  const firstByteMs = connectMs !== null && tlsMs !== null ? connectMs + tlsMs : null;
  if (firstByteMs !== null) {
    return { host: hostKey, connectMs, firstByteMs, outcome: 'ok', detail: `Globalping, ${probe}` };
  }
  const why =
    text(result?.rawOutput).slice(0, 120) ||
    (result ? `status ${text(result.status) || '?'}` : 'sem sonda no Brasil');
  return {
    host: hostKey,
    connectMs,
    firstByteMs: null,
    outcome: 'failed',
    detail: `Globalping, ${probe}: ${why}`,
  };
}

/**
 * Pede uma medição HTTPS por servidor a uma sonda no Brasil e espera as
 * respostas até o prazo. Os servidores sem resposta no prazo ficam de fora; a
 * API fora do ar ou no limite de testes devolve o que já tinha e o motivo.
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
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'monitor-sefaz-collector (+https://github.com/felipesauer/monitor-sefaz)',
  };
  if (options.token?.trim()) headers.authorization = `Bearer ${options.token.trim()}`;

  const pending = new Map<string, string>();
  let reason: string | undefined;
  for (const hostKey of hostKeys.slice(0, GLOBALPING_MAX_HOSTS)) {
    try {
      const res = await fetchImpl(`${GLOBALPING_API}/measurements`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'http',
          target: hostName(hostKey),
          inProgressUpdates: false,
          locations: [{ country: 'BR', limit: 1 }],
          measurementOptions: {
            protocol: 'HTTPS',
            port: Number(/:(\d+)$/.exec(hostKey)?.[1] ?? 443),
            request: { method: 'HEAD', path: '/' },
          },
        }),
        signal: AbortSignal.timeout(Math.max(1000, deadline - now())),
      });
      if (!res.ok) {
        const body = text(await res.text().catch(() => '')).slice(0, 160);
        reason = `criar a medição respondeu HTTP ${res.status} ${body}`.trim();
        // No limite de testes ou com a API recusando, os próximos também falham.
        if (res.status === 429 || res.status >= 500) break;
        continue;
      }
      const id = text(((await res.json()) as { id?: unknown }).id);
      if (id) pending.set(hostKey, id);
    } catch (err) {
      reason = `criar a medição: ${err instanceof Error ? err.message : String(err)}`;
      break;
    }
  }

  const measures: GlobalpingMeasure[] = [];
  while (pending.size && now() < deadline) {
    await sleep(pollMs);
    for (const [hostKey, id] of [...pending]) {
      try {
        const res = await fetchImpl(`${GLOBALPING_API}/measurements/${encodeURIComponent(id)}`, {
          headers: { 'user-agent': headers['user-agent']! },
          signal: AbortSignal.timeout(Math.max(1000, deadline - now())),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as MeasurementJson;
        if (json.status !== 'finished') continue;
        measures.push(measureFromJson(hostKey, json));
        pending.delete(hostKey);
      } catch {
        // Tenta de novo na próxima volta, até o prazo.
      }
    }
  }
  if (pending.size) {
    reason = `${pending.size} medição(ões) sem resultado no prazo` + (reason ? `; ${reason}` : '');
  }
  return reason ? { measures, reason } : { measures };
}
