import {
  COMPACT_HISTORY_KEY,
  CompactHistoryStore,
  decodeKvRound,
  encodeKvRound,
  KV_ROUND_KEY,
  type CompactHistoryDTO,
  type HistoryObservation,
  type StatusSnapshotDTO,
  type SummaryDTO,
  type TextStore,
} from '@monitor-sefaz/contracts';

/**
 * Gravação do histórico compacto no KV do Worker a partir do GitHub Actions.
 * O Worker deixou de coletar (o plano Free corta a CPU da execução agendada);
 * o Actions coleta e grava a rodada aqui, pela API REST do Cloudflare, na
 * mesma chave que o Worker lê para servir `/history`.
 */

export interface KvRestConfig {
  readonly accountId: string;
  readonly namespaceId: string;
  /** Token do Cloudflare com Workers KV Storage: Edit. */
  readonly token: string;
}

/** Prazo de cada chamada à API do KV: muda, ela seguraria os avisos e a publicação da rodada. */
export const KV_TIMEOUT_MS = 15_000;

/** O `fetch` com o prazo do KV em cada chamada. */
export function withKvTimeout(fetchImpl: typeof fetch, timeoutMs = KV_TIMEOUT_MS): typeof fetch {
  return (input, init) => fetchImpl(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

/** O KV do Cloudflare, pela API REST, como armazenamento chave → texto. */
export function kvRestStore(
  config: KvRestConfig,
  baseFetch: typeof fetch = fetch,
  timeoutMs = KV_TIMEOUT_MS
): TextStore {
  const fetchImpl = withKvTimeout(baseFetch, timeoutMs);
  const base =
    `https://api.cloudflare.com/client/v4/accounts/${config.accountId}` +
    `/storage/kv/namespaces/${config.namespaceId}/values/`;
  const auth = { Authorization: `Bearer ${config.token}` };
  return {
    async get(key) {
      const res = await fetchImpl(base + encodeURIComponent(key), { headers: auth });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`KV GET ${key}: HTTP ${res.status}`);
      return res.text();
    },
    async put(key, value) {
      const res = await fetchImpl(base + encodeURIComponent(key), {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'text/plain; charset=utf-8' },
        body: value,
      });
      if (!res.ok) throw new Error(`KV PUT ${key}: HTTP ${res.status}`);
    },
  };
}

/** Uma rodada do snapshot vira as observações que o histórico compacto acumula. */
export function toObservations(snapshot: StatusSnapshotDTO): HistoryObservation[] {
  return snapshot.services.map((s) => ({
    id: s.id,
    state: s.state,
    cStat: s.cStat,
    latencyMs: s.latencyMs,
  }));
}

/** A hora de uma rodada gravada, tirada do resumo dela; `null` se não dá para ler. */
function roundTime(summaryText: string): string | null {
  try {
    const { generatedAt } = JSON.parse(summaryText) as { generatedAt?: unknown };
    return typeof generatedAt === 'string' && !Number.isNaN(Date.parse(generatedAt))
      ? generatedAt
      : null;
  } catch {
    return null;
  }
}

/**
 * Grava a rodada inteira (resumo, snapshot e histórico) numa única chave,
 * `KV_ROUND_KEY`: uma leitura e uma escrita por coleta.
 *
 * Antes eram duas chaves e duas escritas por coleta, ~580 das 1.000 escritas/dia
 * do free tier. O histórico anterior vem da própria rodada gravada; sem rodada
 * (um KV novo), o histórico começa vazio. `COMPACT_HISTORY_KEY` aqui é só o nome
 * que o `CompactHistoryStore` usa: a chave antiga do KV não é mais lida.
 *
 * `onPrevious` recebe a hora da rodada que estava gravada, se dá para lê-la: é por ela que a
 * coleta sabe que voltou de uma parada (`collectionRecovered.ts`).
 */
export async function putRound(
  kv: TextStore,
  summary: SummaryDTO,
  status: StatusSnapshotDTO,
  onInvalid?: (reason: string) => void,
  onPrevious?: (generatedAt: string) => void
): Promise<CompactHistoryDTO> {
  let historyJson: string | null = null;
  // O CompactHistoryStore lê e grava "a chave do histórico". Aqui a leitura sai
  // da rodada gravada e a gravação fica em memória, para ir junto na rodada.
  const view: TextStore = {
    async get(key) {
      if (key !== COMPACT_HISTORY_KEY) return kv.get(key);
      const raw = await kv.get(KV_ROUND_KEY);
      const round = raw === null ? null : decodeKvRound(raw);
      const at = round ? roundTime(round.summary) : null;
      if (at !== null) onPrevious?.(at);
      return round ? round.history : null;
    },
    async put(key, value) {
      if (key !== COMPACT_HISTORY_KEY) return kv.put(key, value);
      historyJson = value;
    },
  };
  const history = await new CompactHistoryStore(view, onInvalid).append(
    toObservations(status),
    Date.parse(status.generatedAt)
  );
  await kv.put(
    KV_ROUND_KEY,
    encodeKvRound(summary, status, historyJson ?? JSON.stringify(history))
  );
  return history;
}

/** As três variáveis do KV, ou null quando falta alguma (num fork, por exemplo). */
export function kvConfigFromEnv(env: Record<string, string | undefined>): KvRestConfig | null {
  const token = env.CLOUDFLARE_KV_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const namespaceId = env.KV_NAMESPACE_ID;
  if (!token || !accountId || !namespaceId) return null;
  return { accountId, namespaceId, token };
}

/**
 * Marca de que a rodada já foi gravada no KV: o horário da rodada, num arquivo
 * fora da pasta publicada (`KV_WRITTEN_FILE`). A coleta grava a rodada assim
 * que o status fica pronto, e o passo `kv-history` do collect.yml só grava de
 * novo quando a marca não bate com o status.json (a gravação da coleta falhou).
 */
export function kvAlreadyWritten(marker: string | null, generatedAt: string): boolean {
  return marker !== null && marker.trim() === generatedAt;
}
