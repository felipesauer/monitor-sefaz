import { ECDH } from 'node:crypto';
import { DOC_LABEL as CATALOG_DOC_LABEL } from '@monitor-sefaz/catalog';
import {
  PUSH_KEY_PREFIX,
  PUSH_VAPID_KEY,
  pushRecordSchema,
  vapidKeysSchema,
  type NotificationEventDTO,
  type PushMessageDTO,
  type PushRecordDTO,
  type PushSubscriptionDTO,
  type VapidKeysDTO,
} from '@monitor-sefaz/contracts';
import { withKvTimeout, type KvRestConfig } from './kvHistory.js';

/**
 * Entrega dos avisos no navegador (Web Push). O Worker guarda as assinaturas
 * no KV (`push:sub:*`); aqui, depois da coleta, cada transição de estado vira um
 * aviso para quem acompanha a UF (ou a NFS-e Nacional), e cada Nota Técnica nova
 * vira aviso para quem pediu. Só lê o KV quando há o que avisar.
 */

/** A sigla do catalog. O evento traz o documento como texto, que pode não estar nela. */
const DOC_LABEL: Readonly<Record<string, string>> = CATALOG_DOC_LABEL;

/** Estados que são queda de verdade. ERROR é falha da leitura, não da SEFAZ. */
const REAL_PROBLEM = new Set(['DOWN', 'SLOWDOWN']);

/** As transições de serviço que viram aviso no navegador. */
export function pushableEvents(events: readonly NotificationEventDTO[]): NotificationEventDTO[] {
  return events.filter((e) => {
    if (!e.uf || !e.document) return false;
    switch (e.type) {
      case 'SERVICE_DOWN':
        return REAL_PROBLEM.has(e.currentState ?? '');
      case 'SERVICE_RECOVERED':
        // Quem voltou pela contingência também gera o CONTINGENCY_ENTERED, que diz o que houve.
        return REAL_PROBLEM.has(e.previousState ?? '') && e.currentState !== 'CONTINGENCY';
      case 'CONTINGENCY_ENTERED':
        return true;
      case 'CONTINGENCY_EXITED':
        return e.currentState !== 'ERROR';
      default:
        return false;
    }
  });
}

function phrase(event: NotificationEventDTO): string {
  const doc = DOC_LABEL[event.document ?? ''] ?? event.document ?? 'Serviço';
  switch (event.type) {
    case 'SERVICE_DOWN':
      return event.currentState === 'SLOWDOWN' ? `${doc} instável` : `${doc} fora do ar`;
    case 'SERVICE_RECOVERED':
      return `${doc} voltou ao normal`;
    case 'CONTINGENCY_ENTERED':
      return `${doc} em contingência`;
    default:
      return `${doc} saiu da contingência`;
  }
}

/** Hora de Brasília, "14:05". */
function brasiliaTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso));
}

/** A chave das assinaturas que acompanham a NFS-e Nacional. */
export const NFSE_PUSH_TOPIC = 'NFSE';

/**
 * O aviso da NFS-e Nacional: uma ou mais APIs de produção (Sefin, ADN) caíram
 * ou voltaram nesta coleta. Sem evento da NFS-e, `null`.
 */
export function nfseMessage(events: readonly NotificationEventDTO[]): PushMessageDTO | null {
  const list = events.filter((e) => e.type === 'NFSE_DOWN' || e.type === 'NFSE_RECOVERED');
  if (!list.length) return null;
  const nfsePhrase = (e: NotificationEventDTO): string => {
    const raw = e.payload?.name;
    const name = typeof raw === 'string' && raw ? raw.replace(/ \(.*\)$/, '') : 'API';
    return e.type === 'NFSE_DOWN' ? `${name} fora do ar` : `${name} voltou ao normal`;
  };
  const phrases = [...new Set(list.map(nfsePhrase))];
  const first = list[0]!;
  const single = phrases.length === 1;
  const since = first.payload?.since;
  const seen =
    single && first.type === 'NFSE_DOWN' && typeof since === 'string'
      ? `Fora desde as ${brasiliaTime(since)}`
      : `Visto às ${brasiliaTime(first.occurredAt)}`;
  return {
    title: single ? `NFS-e Nacional: ${phrases[0]}` : `NFS-e Nacional: ${phrases.length} mudanças`,
    body: single
      ? `${seen} (horário de Brasília).`
      : `${phrases.join('; ')}. ${seen} (horário de Brasília).`,
    path: 'nfse-nacional/',
    tag: 'nfse-nacional',
  };
}

/** A chave das assinaturas que querem saber de Nota Técnica nova. */
export const NT_PUSH_TOPIC = 'NT';

/**
 * O aviso de Nota Técnica nova: as NTs que a coleta viu pela primeira vez. Uma
 * só leva o título dela no corpo; várias, a contagem e o título da primeira.
 * Sem NT nova, `null`.
 */
export function ntMessage(events: readonly NotificationEventDTO[]): PushMessageDTO | null {
  const titles = [
    ...new Set(
      events
        .filter((e) => e.type === 'TECHNICAL_NOTE')
        .map((e) => e.payload?.title)
        .filter((t): t is string => typeof t === 'string' && t.trim() !== '')
        .map((t) => t.trim())
    ),
  ];
  if (!titles.length) return null;
  const single = titles.length === 1;
  const clip = (t: string) => (t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t);
  return {
    title: single ? 'Nota Técnica nova' : `${titles.length} Notas Técnicas novas`,
    body: single ? clip(titles[0]!) : `${clip(titles[0]!)} e mais ${titles.length - 1}.`,
    path: 'noticias/',
    tag: 'notas-tecnicas',
  };
}

/** A chave das assinaturas das falhas do BP-e, em qualquer UF. */
export const BPE_PUSH_TOPIC = 'BPE';

/** A chave das assinaturas das Notas Técnicas só do BP-e. */
export const BPE_NT_PUSH_TOPIC = 'BPE_NT';

/**
 * O aviso do BP-e: o que mudou nesta coleta e em quais UFs. Uma queda do SVRS
 * atinge 22 UFs de uma vez e vira um aviso só. Sem mudança no BP-e, `null`.
 */
export function bpeMessage(events: readonly NotificationEventDTO[]): PushMessageDTO | null {
  const list = pushableEvents(events).filter((e) => e.document === 'BPe');
  if (!list.length) return null;
  const ufsByPhrase = new Map<string, string[]>();
  for (const e of list) {
    ufsByPhrase.set(phrase(e), [...(ufsByPhrase.get(phrase(e)) ?? []), e.uf!]);
  }
  const single = ufsByPhrase.size === 1;
  const parts = [...ufsByPhrase].map(([text, ufs]) => `${text}: ${[...new Set(ufs)].join(', ')}`);
  return {
    title: single ? [...ufsByPhrase.keys()][0]! : `BP-e: ${ufsByPhrase.size} mudanças`,
    body: `${parts.join('; ')}. Visto às ${brasiliaTime(list[0]!.occurredAt)} (horário de Brasília).`,
    path: 'bpe/',
    tag: 'bpe',
  };
}

/**
 * Um aviso por UF, com as mudanças daquela UF nesta coleta, um da NFS-e
 * Nacional na chave `NFSE`, quando ela mudou, e um de Nota Técnica nova na
 * chave `NT`, quando saiu alguma. O BP-e tem os dele em `BPE` e `BPE_NT`.
 */
export function messagesByUf(events: readonly NotificationEventDTO[]): Map<string, PushMessageDTO> {
  const byUf = new Map<string, NotificationEventDTO[]>();
  for (const event of pushableEvents(events)) {
    const list = byUf.get(event.uf!) ?? [];
    list.push(event);
    byUf.set(event.uf!, list);
  }
  const messages = new Map<string, PushMessageDTO>();
  for (const [uf, list] of byUf) {
    const phrases = [...new Set(list.map(phrase))];
    const at = brasiliaTime(list[0]!.occurredAt);
    const single = phrases.length === 1;
    messages.set(uf, {
      title: single ? `SEFAZ-${uf}: ${phrases[0]}` : `SEFAZ-${uf}: ${phrases.length} mudanças`,
      body: single
        ? `Visto às ${at} (horário de Brasília).`
        : `${phrases.join('; ')}. Visto às ${at} (horário de Brasília).`,
      path: `sefaz-${uf.toLowerCase()}/`,
      tag: `sefaz-${uf.toLowerCase()}`,
    });
  }
  const nfse = nfseMessage(events);
  if (nfse) messages.set(NFSE_PUSH_TOPIC, nfse);
  const nt = ntMessage(events);
  if (nt) messages.set(NT_PUSH_TOPIC, nt);
  const bpe = bpeMessage(events);
  if (bpe) messages.set(BPE_PUSH_TOPIC, bpe);
  const bpeNt = ntMessage(events.filter((e) => e.payload?.document === 'BPe'));
  if (bpeNt) {
    messages.set(BPE_NT_PUSH_TOPIC, {
      ...bpeNt,
      title: `BP-e: ${bpeNt.title}`,
      path: 'bpe/',
      tag: 'bpe-notas-tecnicas',
    });
  }
  return messages;
}

/** O que a entrega precisa do KV: listar, ler e apagar assinaturas. */
export interface PushStore {
  listKeys(prefix: string): Promise<string[]>;
  get(key: string): Promise<string | null>;
  /**
   * Lê até `KV_BULK_GET_MAX` chaves num pedido só. A que não existe fica fora do mapa;
   * se a leitura falhar, rejeita, e nenhuma chave passa por inexistente.
   */
  getMany(keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Chaves por pedido da leitura em lote do KV (`keys`: "maximum of 100" na API). */
export const KV_BULK_GET_MAX = 100;

export interface VapidPair {
  readonly publicKey: string;
  readonly privateKey: string;
}

/**
 * As chaves VAPID guardadas no KV. Na primeira vez (chave ausente ou ilegível)
 * gera um par novo e grava: assim os avisos ligam sem ninguém copiar chave para
 * o GitHub. Trocar o par invalida as assinaturas antigas, por isso só se gera
 * quando não há nenhum válido.
 */
export async function ensureVapidKeys(
  store: PushStore,
  generate: () => VapidPair,
  now: Date = new Date()
): Promise<VapidPair & { readonly created: boolean }> {
  const raw = await store.get(PUSH_VAPID_KEY);
  if (raw) {
    try {
      const parsed = vapidKeysSchema.safeParse(JSON.parse(raw) as unknown);
      if (parsed.success) {
        return {
          publicKey: parsed.data.publicKey,
          privateKey: parsed.data.privateKey,
          created: false,
        };
      }
    } catch {
      // JSON quebrado: cai na geração abaixo.
    }
  }
  const pair = generate();
  const record: VapidKeysDTO = { v: 1, ...pair, createdAt: now.toISOString() };
  await store.put(PUSH_VAPID_KEY, JSON.stringify(record));
  return { ...pair, created: true };
}

/** O KV pela API REST do Cloudflare (o mesmo token da gravação da rodada). */
export function kvPushStore(config: KvRestConfig, baseFetch: typeof fetch = fetch): PushStore {
  const fetchImpl = withKvTimeout(baseFetch);
  const ns =
    `https://api.cloudflare.com/client/v4/accounts/${config.accountId}` +
    `/storage/kv/namespaces/${config.namespaceId}`;
  const auth = { Authorization: `Bearer ${config.token}` };
  return {
    async listKeys(prefix) {
      const keys: string[] = [];
      let cursor = '';
      // Uma página tem até 1.000 chaves; o teto evita laço sem fim.
      for (let page = 0; page < 20; page++) {
        const url = new URL(`${ns}/keys`);
        url.searchParams.set('prefix', prefix);
        url.searchParams.set('limit', '1000');
        if (cursor) url.searchParams.set('cursor', cursor);
        const res = await fetchImpl(url, { headers: auth });
        if (!res.ok) throw new Error(`KV list: HTTP ${res.status}`);
        const body = (await res.json()) as {
          result?: { name: string }[];
          result_info?: { cursor?: string };
        };
        for (const item of body.result ?? []) keys.push(item.name);
        cursor = body.result_info?.cursor ?? '';
        if (!cursor) break;
      }
      return keys;
    },
    async get(key) {
      const res = await fetchImpl(`${ns}/values/${encodeURIComponent(key)}`, { headers: auth });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`KV GET: HTTP ${res.status}`);
      return res.text();
    },
    // https://developers.cloudflare.com/api/resources/kv/subresources/namespaces/methods/bulk_get/
    async getMany(keys) {
      const res = await fetchImpl(`${ns}/bulk/get`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys, type: 'text' }),
      });
      if (!res.ok) throw new Error(`KV bulk get: HTTP ${res.status}`);
      // O erro do JSON.parse cita um pedaço do texto, que aqui é a assinatura de alguém.
      const body = (await res.json().catch(() => null)) as {
        result?: { values?: Record<string, unknown> | null } | null;
      } | null;
      const values = body?.result?.values;
      if (!values) throw new Error('KV bulk get: resposta fora do formato');
      return new Map(
        Object.entries(values).filter((entry): entry is [string, string] => {
          return typeof entry[1] === 'string';
        })
      );
    },
    async put(key, value) {
      const res = await fetchImpl(`${ns}/values/${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'text/plain' },
        body: value,
      });
      if (!res.ok) throw new Error(`KV PUT: HTTP ${res.status}`);
    },
    async delete(key) {
      const res = await fetchImpl(`${ns}/values/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: auth,
      });
      if (!res.ok && res.status !== 404) throw new Error(`KV DELETE: HTTP ${res.status}`);
    },
  };
}

/** Envia um aviso; devolve o status HTTP do serviço de push. */
export type PushSender = (subscription: PushSubscriptionDTO, payload: string) => Promise<number>;

export interface PushDeliveryResult {
  readonly subscriptions: number;
  readonly sent: number;
  readonly failed: number;
  readonly removed: number;
  /** Assinaturas que a leitura do KV não trouxe por falha: quem as fez ficou sem o aviso. */
  readonly unread: number;
}

/**
 * Teto de assinaturas atendidas por coleta, para a etapa não crescer sem limite.
 * Só as que dá para usar contam: uma inválida não tira o lugar de outra.
 */
export const MAX_PUSH_SUBSCRIPTIONS = 5000;
const BATCH_SIZE = 20;
/** Quantas das recusadas de vez saem por coleta: o KV Free tem 1.000 exclusões por dia. */
export const MAX_REJECTED_REMOVALS = 100;
/** Tentativas de ler um lote, e a espera entre elas. */
const READ_ATTEMPTS = 3;
const READ_RETRY_MS = 2_000;

/** A assinatura gravada, `'invalid'` se a chave não serve para cifrar, ou `null` se é ilegível. */
function readSubscription(raw: string): PushRecordDTO | 'invalid' | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = pushRecordSchema.safeParse(json);
  if (!parsed.success) {
    // Só a chave condena: um assunto que esta versão não conhece, por exemplo,
    // pode ter sido gravado por um Worker mais novo.
    const badKey = parsed.error.issues.some((i) =>
      i.path.join('.').startsWith('subscription.keys.')
    );
    return badKey ? 'invalid' : null;
  }
  try {
    ECDH.convertKey(parsed.data.subscription.keys.p256dh, 'prime256v1', 'base64url');
  } catch {
    return 'invalid'; // tem o formato certo, mas não é um ponto da curva
  }
  return parsed.data;
}

const hostOf = (endpoint: string): string => new URL(endpoint).host;

/** O endereço do serviço de push não existe. `EAI_AGAIN`, por exemplo, é só uma falha de DNS. */
const isUnknownHost = (err: unknown): boolean =>
  (err as { code?: unknown } | null)?.code === 'ENOTFOUND';

/**
 * Entrega os avisos desta coleta. Sem transição que interesse, não toca o KV.
 * Assinatura que o serviço de push dá como inexistente (404/410), ou com chave que
 * não serve para cifrar, é apagada. A recusada de outro jeito (400, 403 ou endereço que não
 * existe) só sai quando a mesma coleta mostra que o defeito é dela, e não nosso: outra entrega
 * no mesmo serviço deu certo ou, para o endereço, algum serviço respondeu. Quem ainda usa o
 * site volta a se cadastrar na visita seguinte. A que não deu para ler do KV é contada em `unread`,
 * e o motivo vai para o log, sem a chave nem o endereço dela.
 */
export async function deliverPush(
  events: readonly NotificationEventDTO[],
  store: PushStore,
  send: PushSender,
  log: (line: string) => void = () => {},
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  random: () => number = Math.random
): Promise<PushDeliveryResult> {
  const messages = messagesByUf(events);
  const empty = { subscriptions: 0, sent: 0, failed: 0, removed: 0, unread: 0 };
  if (messages.size === 0) return empty;

  const listed = await store.listKeys(PUSH_KEY_PREFIX);
  // Acima do teto, começa num ponto sorteado: a sobra não cai sempre nas mesmas pessoas.
  const first = listed.length > MAX_PUSH_SUBSCRIPTIONS ? Math.floor(random() * listed.length) : 0;
  const keys = [...listed.slice(first), ...listed.slice(0, first)];
  let subscriptions = 0;
  let sent = 0;
  let failed = 0;
  let removed = 0;
  let unread = 0;
  let attempts = READ_ATTEMPTS;
  /** Serviços que responderam, e os que aceitaram ao menos um aviso, nesta coleta. */
  const answered = new Set<string>();
  const accepted = new Set<string>();
  const rejected: { key: string; host: string; unknownHost: boolean }[] = [];

  const read = async (batch: readonly string[]): Promise<ReadonlyMap<string, string>> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await store.getMany(batch);
      } catch (err) {
        if (attempt < attempts) {
          await sleep(READ_RETRY_MS);
          continue;
        }
        // Com o KV fora, insistir em cada lote só atrasaria a coleta: os próximos têm uma chance.
        attempts = 1;
        unread += batch.length;
        const reason = err instanceof Error ? err.message : String(err);
        log(`push: ${batch.length} assinaturas não lidas, sem aviso nesta coleta (${reason})`);
        return new Map();
      }
    }
  };

  const deliver = async (key: string, raw: string): Promise<void> => {
    const record = readSubscription(raw);
    if (record === null) return;
    if (record === 'invalid') {
      await store.delete(key).then(
        () => void removed++,
        (err: unknown) => log(`push: assinatura inválida não apagada (${String(err)})`)
      );
      return;
    }
    subscriptions++;
    const host = hostOf(record.subscription.endpoint);
    for (const topic of record.ufs) {
      const message = messages.get(topic);
      if (!message) continue;
      try {
        const status = await send(record.subscription, JSON.stringify(message));
        answered.add(host);
        if (status === 404 || status === 410) {
          await store.delete(key);
          removed++;
          return;
        }
        if (status >= 200 && status < 300) {
          sent++;
          accepted.add(host);
          continue;
        }
        failed++;
        if (status === 400 || status === 403) {
          rejected.push({ key, host, unknownHost: false });
          return;
        }
      } catch (err) {
        failed++;
        if (isUnknownHost(err)) {
          rejected.push({ key, host, unknownHost: true });
          return;
        }
        log(`push: falha ao enviar (${err instanceof Error ? err.message : String(err)})`);
      }
    }
  };

  for (let k = 0; k < keys.length && subscriptions < MAX_PUSH_SUBSCRIPTIONS; k += KV_BULK_GET_MAX) {
    const found = [...(await read(keys.slice(k, k + KV_BULK_GET_MAX)))];
    for (let i = 0; i < found.length && subscriptions < MAX_PUSH_SUBSCRIPTIONS;) {
      const size = Math.min(BATCH_SIZE, MAX_PUSH_SUBSCRIPTIONS - subscriptions);
      await Promise.all(found.slice(i, i + size).map(([key, raw]) => deliver(key, raw)));
      i += size;
    }
  }

  const theirFault = rejected
    .filter(({ host, unknownHost }) => (unknownHost ? answered.size > 0 : accepted.has(host)))
    .slice(0, MAX_REJECTED_REMOVALS);
  for (const { key } of theirFault) {
    try {
      await store.delete(key);
      removed++;
    } catch (err) {
      log(`push: assinatura recusada não apagada (${String(err)})`);
      break; // a cota de exclusões do dia acabou: a próxima coleta continua
    }
  }
  if (rejected.length > 0) log(`push: ${rejected.length} assinaturas recusadas de vez`);
  if (listed.length > MAX_PUSH_SUBSCRIPTIONS) {
    log(
      `push: ${listed.length} assinaturas, acima do teto de ${MAX_PUSH_SUBSCRIPTIONS} por coleta`
    );
  }

  return { subscriptions, sent, failed, removed, unread };
}
