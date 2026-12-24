import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it, vi } from 'vitest';
import {
  PUSH_KEY_PREFIX,
  PUSH_VAPID_KEY,
  type NotificationEventDTO,
} from '@monitor-sefaz/contracts';
import {
  deliverPush,
  MAX_PUSH_SUBSCRIPTIONS,
  MAX_REJECTED_REMOVALS,
  ensureVapidKeys,
  KV_BULK_GET_MAX,
  kvPushStore,
  messagesByUf,
  ntMessage,
  pushableEvents,
  type PushSender,
  type PushStore,
} from '../src/webPush.js';

const at = '2026-12-15T17:05:00.000Z';

function event(partial: Partial<NotificationEventDTO>): NotificationEventDTO {
  return {
    type: 'SERVICE_DOWN',
    serviceId: 'NFe:MT',
    uf: 'MT',
    document: 'NFe',
    previousState: 'OPERATIONAL',
    currentState: 'DOWN',
    occurredAt: at,
    ...partial,
  } as NotificationEventDTO;
}

/** Chaves no formato que o navegador entrega; `p256dh` é um ponto de verdade da P-256. */
const validKeys = {
  p256dh: 'BIVLv_zGt-SU_f9ICqb3tJN2JTgmq0WhAGX9s5_vwwGZ8E_XH57sNK5UhDXgqV77lQ7Pi3X1DFk17zRg8Vtp9Rk',
  auth: 'ypeBEsobvcr6wjGzmiPcTQ',
};

const record = (endpoint: string, ufs: string[], keys = validKeys) =>
  JSON.stringify({
    v: 1,
    subscription: { endpoint, keys },
    ufs,
    updatedAt: at,
  });

function memoryStore(entries: Record<string, string>): PushStore & { deleted: string[] } {
  const deleted: string[] = [];
  return {
    deleted,
    listKeys: vi.fn(async (prefix: string) =>
      Object.keys(entries).filter((k) => k.startsWith(prefix))
    ),
    get: vi.fn(async (key: string) => entries[key] ?? null),
    getMany: vi.fn(
      async (keys: readonly string[]) =>
        new Map(keys.flatMap((k) => (k in entries ? [[k, entries[k]!] as const] : [])))
    ),
    put: vi.fn(async (key: string, value: string) => void (entries[key] = value)),
    delete: vi.fn(async (key: string) => void deleted.push(key)),
  };
}

describe('pushableEvents', () => {
  it('ignora falha de leitura (ERROR) e eventos que não são de serviço', () => {
    const events = [
      event({}),
      event({ currentState: 'ERROR' }),
      event({ type: 'SERVICE_RECOVERED', previousState: 'ERROR', currentState: 'OPERATIONAL' }),
      event({ type: 'SERVICE_RECOVERED', previousState: 'DOWN', currentState: 'OPERATIONAL' }),
      event({ type: 'TECHNICAL_NOTE', serviceId: undefined, uf: undefined }),
    ];
    expect(pushableEvents(events).map((e) => `${e.type}:${e.previousState}`)).toEqual([
      'SERVICE_DOWN:OPERATIONAL',
      'SERVICE_RECOVERED:DOWN',
    ]);
  });
});

describe('messagesByUf', () => {
  it('um aviso por UF, com hora de Brasília', () => {
    const messages = messagesByUf([
      event({}),
      event({ serviceId: 'CTe:MT', document: DocumentType.CTe, currentState: 'SLOWDOWN' }),
      event({
        serviceId: 'NFe:SP',
        uf: 'SP',
        type: 'CONTINGENCY_ENTERED',
        currentState: 'CONTINGENCY',
      }),
    ]);
    expect(messages.get('MT')).toEqual({
      title: 'SEFAZ-MT: 2 mudanças',
      body: 'NF-e fora do ar; CT-e instável. Visto às 14:05 (horário de Brasília).',
      path: 'sefaz-mt/',
      tag: 'sefaz-mt',
    });
    expect(messages.get('SP')?.title).toBe('SEFAZ-SP: NF-e em contingência');
  });

  it('quem voltou pela contingência não vira "voltou ao normal"', () => {
    const change = { previousState: 'DOWN', currentState: 'CONTINGENCY' } as const;
    const messages = messagesByUf([
      event({ ...change, type: 'SERVICE_RECOVERED' }),
      event({ ...change, type: 'CONTINGENCY_ENTERED' }),
    ]);
    expect(messages.get('MT')?.title).toBe('SEFAZ-MT: NF-e em contingência');
  });
});

describe('aviso da NFS-e Nacional', () => {
  const nfseDown: NotificationEventDTO = {
    type: 'NFSE_DOWN',
    serviceId: 'NFSe:sefin',
    occurredAt: at,
    payload: { api: 'sefin', name: 'Sefin Nacional', since: '2026-12-15T17:00:00.000Z' },
  };
  const adnBack: NotificationEventDTO = {
    type: 'NFSE_RECOVERED',
    serviceId: 'NFSe:adn',
    occurredAt: at,
    payload: { api: 'adn', name: 'ADN (Ambiente de Dados Nacional)', minutes: 20 },
  };

  it('vai na chave NFSE, com a hora em que caiu', () => {
    expect(messagesByUf([nfseDown]).get('NFSE')).toEqual({
      title: 'NFS-e Nacional: Sefin Nacional fora do ar',
      body: 'Fora desde as 14:00 (horário de Brasília).',
      path: 'nfse-nacional/',
      tag: 'nfse-nacional',
    });
  });

  it('junta as duas APIs num aviso só e não entra no aviso das UFs', () => {
    const messages = messagesByUf([nfseDown, adnBack, event({})]);
    expect(messages.get('NFSE')?.title).toBe('NFS-e Nacional: 2 mudanças');
    expect(messages.get('NFSE')?.body).toBe(
      'Sefin Nacional fora do ar; ADN voltou ao normal. Visto às 14:05 (horário de Brasília).'
    );
    expect(messages.get('MT')?.title).toBe('SEFAZ-MT: NF-e fora do ar');
    expect([...messages.keys()].sort()).toEqual(['MT', 'NFSE']);
  });

  it('entrega só a quem acompanha a NFS-e', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record('https://fcm.googleapis.com/fcm/send/a', ['MT']),
      [`${PUSH_KEY_PREFIX}b`]: record('https://fcm.googleapis.com/fcm/send/b', ['NFSE', 'SP']),
    });
    const send = vi.fn(async () => 201);
    const result = await deliverPush([nfseDown], store, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0] as unknown[])[0]).toMatchObject({
      endpoint: 'https://fcm.googleapis.com/fcm/send/b',
    });
    expect(result.sent).toBe(1);
  });
});

describe('aviso de Nota Técnica nova', () => {
  const nt = (title: string): NotificationEventDTO => ({
    type: 'TECHNICAL_NOTE',
    occurredAt: at,
    payload: { title, link: 'https://www.nfe.fazenda.gov.br/x', document: 'NFe' },
  });

  it('uma NT vai na chave NT, com o título dela e o caminho das notícias', () => {
    expect(messagesByUf([nt('NT 2026.002 v1.10')]).get('NT')).toEqual({
      title: 'Nota Técnica nova',
      body: 'NT 2026.002 v1.10',
      path: 'noticias/',
      tag: 'notas-tecnicas',
    });
  });

  it('várias NTs viram um aviso só, com a contagem, e não entram no aviso das UFs', () => {
    const messages = messagesByUf([nt('NT A'), nt('NT B'), nt('NT A'), event({})]);
    expect(messages.get('NT')).toMatchObject({
      title: '2 Notas Técnicas novas',
      body: 'NT A e mais 1.',
    });
    expect([...messages.keys()].sort()).toEqual(['MT', 'NT']);
  });

  it('sem NT, ou sem título, não há aviso; título longo é cortado', () => {
    expect(ntMessage([event({})])).toBeNull();
    expect(ntMessage([nt('  ')])).toBeNull();
    const body = ntMessage([nt('x'.repeat(300))])!.body;
    expect(body.length).toBe(140);
    expect(body.endsWith('…')).toBe(true);
  });

  it('entrega só a quem pediu aviso de Nota Técnica', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record('https://fcm.googleapis.com/fcm/send/a', ['MT', 'NFSE']),
      [`${PUSH_KEY_PREFIX}b`]: record('https://fcm.googleapis.com/fcm/send/b', ['NT']),
    });
    const send = vi.fn(async () => 201);
    const result = await deliverPush([nt('NT 2026.002')], store, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0] as unknown[])[0]).toMatchObject({
      endpoint: 'https://fcm.googleapis.com/fcm/send/b',
    });
    expect(result.sent).toBe(1);
  });
});

describe('deliverPush', () => {
  it('não lê o KV quando não há o que avisar', async () => {
    const store = memoryStore({});
    const send = vi.fn();
    const result = await deliverPush([event({ currentState: 'ERROR' })], store, send);
    expect(result.subscriptions).toBe(0);
    expect(store.listKeys).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('envia só a quem acompanha a UF e apaga assinatura vencida', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record('https://fcm.googleapis.com/fcm/send/a', ['MT']),
      [`${PUSH_KEY_PREFIX}b`]: record('https://fcm.googleapis.com/fcm/send/b', ['SP']),
      [`${PUSH_KEY_PREFIX}c`]: record('https://fcm.googleapis.com/fcm/send/c', ['MT', 'SP']),
      [`${PUSH_KEY_PREFIX}d`]: '{quebrado',
      'round:v2': 'não é assinatura',
    });
    const send = vi.fn<PushSender>(async (sub) => (sub.endpoint.endsWith('/c') ? 410 : 201));
    const result = await deliverPush([event({})], store, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(send.mock.calls[0]![1]).title).toBe('SEFAZ-MT: NF-e fora do ar');
    expect(result).toEqual({ subscriptions: 3, sent: 1, failed: 0, removed: 1, unread: 0 });
    expect(store.deleted).toEqual([`${PUSH_KEY_PREFIX}c`]);
  });
});

describe('deliverPush com assinaturas que não servem', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/x';
  const offCurve = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');

  it('apaga a de chave inválida, sem tentar enviar', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record(endpoint, ['MT'], { ...validKeys, p256dh: 'a' }),
      [`${PUSH_KEY_PREFIX}b`]: record(endpoint, ['SP'], { ...validKeys, auth: 'b' }),
      [`${PUSH_KEY_PREFIX}c`]: record(endpoint, ['MT'], { ...validKeys, p256dh: offCurve }),
      [`${PUSH_KEY_PREFIX}d`]: record(endpoint, ['MT']),
    });
    const send = vi.fn(async () => 201);
    const result = await deliverPush([event({})], store, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ subscriptions: 1, sent: 1, failed: 0, removed: 3, unread: 0 });
    expect(store.deleted.sort()).toEqual(['a', 'b', 'c'].map((k) => PUSH_KEY_PREFIX + k));
  });

  it('não apaga a que esta versão não entende por outro motivo', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record(endpoint, ['MT', 'ASSUNTO_NOVO']),
      [`${PUSH_KEY_PREFIX}b`]: '{quebrado',
    });
    const result = await deliverPush([event({})], store, vi.fn());
    expect(result).toEqual({ subscriptions: 0, sent: 0, failed: 0, removed: 0, unread: 0 });
    expect(store.deleted).toEqual([]);
  });

  it('as inválidas não tiram o lugar das que servem no teto por coleta', async () => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS; i++) {
      entries[`${PUSH_KEY_PREFIX}a${i}`] = record(endpoint, ['MT'], { p256dh: 'a', auth: 'b' });
    }
    entries[`${PUSH_KEY_PREFIX}b`] = record(endpoint, ['MT']);
    const send = vi.fn(async () => 201);
    const result = await deliverPush([event({})], memoryStore(entries), send);
    expect(result).toMatchObject({ subscriptions: 1, sent: 1, removed: MAX_PUSH_SUBSCRIPTIONS });
  });

  it('se a exclusão falha, registra e segue', async () => {
    const store = memoryStore({
      [`${PUSH_KEY_PREFIX}a`]: record(endpoint, ['MT'], { ...validKeys, p256dh: 'a' }),
      [`${PUSH_KEY_PREFIX}b`]: record(endpoint, ['MT']),
    });
    store.delete = vi.fn(async () => {
      throw new Error('KV DELETE: HTTP 429');
    });
    const log = vi.fn();
    const result = await deliverPush([event({})], store, async () => 201, log);
    expect(result).toMatchObject({ sent: 1, removed: 0 });
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('o teto vale para as que servem', async () => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS + 5; i++) {
      entries[`${PUSH_KEY_PREFIX}${i}`] = record(endpoint, ['SP']);
    }
    const result = await deliverPush([event({})], memoryStore(entries), vi.fn());
    expect(result.subscriptions).toBe(MAX_PUSH_SUBSCRIPTIONS);
  });
});

describe('deliverPush com assinaturas recusadas de vez', () => {
  const fcm = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;
  const windows = 'https://nao-existe.notify.windows.com/w/x';
  const notFound = () => Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
  const noWait = async () => {};
  const deliver = (endpoints: Record<string, string>, send: PushSender, random = () => 0) => {
    const store = memoryStore(
      Object.fromEntries(
        Object.entries(endpoints).map(([k, url]) => [PUSH_KEY_PREFIX + k, record(url, ['MT'])])
      )
    );
    const log = vi.fn();
    return deliverPush([event({})], store, send, log, noWait, random).then((result) => ({
      result,
      deleted: store.deleted.map((k) => k.slice(PUSH_KEY_PREFIX.length)).sort(),
      log: log.mock.calls.map(([line]) => String(line)),
    }));
  };

  it('apaga a que o serviço recusa ou cujo endereço não existe, se as outras funcionam', async () => {
    const { result, deleted } = await deliver(
      { a: fcm('ok'), b: fcm('400'), c: fcm('403'), d: fcm('500'), e: windows },
      async ({ endpoint }) => {
        if (endpoint === windows) throw notFound();
        return Number(endpoint.split('/').at(-1)) || 201;
      }
    );
    expect(deleted).toEqual(['b', 'c', 'e']);
    expect(result).toMatchObject({ subscriptions: 5, sent: 1, failed: 4, removed: 3 });
  });

  it('não apaga ninguém quando o defeito pode ser nosso', async () => {
    // Todas recusadas: pode ser a nossa chave. Nada responde: pode ser o DNS da coleta.
    const refused = await deliver({ a: fcm('a'), b: fcm('b') }, async () => 403);
    expect(refused.deleted).toEqual([]);
    const offline = await deliver({ a: fcm('a'), e: windows }, async () => {
      throw notFound();
    });
    expect(offline.deleted).toEqual([]);
    // Falha passageira de DNS não é "o endereço não existe".
    const flaky = await deliver({ a: fcm('a'), e: windows }, async ({ endpoint }) => {
      if (endpoint === windows) throw Object.assign(new Error('dns'), { code: 'EAI_AGAIN' });
      return 201;
    });
    expect(flaky.deleted).toEqual([]);
  });

  it('apaga até o limite por coleta', async () => {
    const endpoints: Record<string, string> = { ok: fcm('ok') };
    for (let i = 0; i < MAX_REJECTED_REMOVALS + 20; i++) endpoints[`x${i}`] = fcm(`x${i}`);
    const { result } = await deliver(endpoints, async ({ endpoint }) =>
      endpoint.endsWith('/ok') ? 201 : 400
    );
    expect(result.removed).toBe(MAX_REJECTED_REMOVALS);
  });

  it('acima do teto, começa num ponto sorteado e avisa no log', async () => {
    const endpoints = Object.fromEntries(
      Array.from({ length: MAX_PUSH_SUBSCRIPTIONS + 10 }, (_, i) => [i, fcm(String(i))])
    );
    const seen = new Set<string>();
    const { result, log } = await deliver(
      endpoints,
      async ({ endpoint }) => (seen.add(endpoint), 201),
      () => 0.999
    );
    expect(result.subscriptions).toBe(MAX_PUSH_SUBSCRIPTIONS);
    expect(seen.has(fcm(String(MAX_PUSH_SUBSCRIPTIONS + 9)))).toBe(true);
    expect(log).toEqual(['push: 5010 assinaturas, acima do teto de 5000 por coleta']);
  });
});

describe('deliverPush quando o KV falha ao ler', () => {
  const endpoint = (i: number) => `https://fcm.googleapis.com/fcm/send/${i}`;
  const many = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`${PUSH_KEY_PREFIX}${i}`, record(endpoint(i), ['MT'])])
    );
  const noWait = async () => {};

  it('lê em lotes, dentro do limite da API, e não uma por uma', async () => {
    const store = memoryStore(many(250));
    const result = await deliverPush([event({})], store, async () => 201);
    expect(result).toMatchObject({ subscriptions: 250, sent: 250, unread: 0 });
    const sizes = vi.mocked(store.getMany).mock.calls.map(([keys]) => keys.length);
    expect(sizes).toEqual([KV_BULK_GET_MAX, KV_BULK_GET_MAX, 50]);
    expect(store.get).not.toHaveBeenCalled();
  });

  it('uma falha pontual é tentada de novo, e ninguém fica de fora', async () => {
    const store = memoryStore(many(3));
    vi.mocked(store.getMany).mockRejectedValueOnce(new Error('KV bulk get: HTTP 503'));
    const log = vi.fn();
    const result = await deliverPush([event({})], store, async () => 201, log, noWait);
    expect(result).toMatchObject({ sent: 3, unread: 0 });
    expect(log).not.toHaveBeenCalled();
  });

  it('3.000 assinaturas e limite de taxa no meio: conta e registra quem ficou sem aviso', async () => {
    const store = memoryStore(many(3000));
    const readAll = store.getMany;
    let reads = 0;
    store.getMany = vi.fn(async (keys) => {
      if (++reads > 12) throw new Error('KV bulk get: HTTP 429');
      return readAll(keys);
    });
    const log = vi.fn();
    const sleep = vi.fn(noWait);
    const result = await deliverPush([event({})], store, async () => 201, log, sleep);
    expect(result).toMatchObject({ subscriptions: 1200, sent: 1200, failed: 0, unread: 1800 });
    // Insiste no primeiro lote que falha, e não espera por cada um dos outros.
    expect(sleep).toHaveBeenCalledTimes(2);
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(18);
    expect(lines[0]).toBe(
      'push: 100 assinaturas não lidas, sem aviso nesta coleta (KV bulk get: HTTP 429)'
    );
    expect(lines.join('\n')).not.toMatch(/push:sub|fcm|BIVLv/);
  });

  it('assinatura apagada entre a lista e a leitura não conta como falha', async () => {
    const store = memoryStore(many(2));
    store.listKeys = vi.fn(async () => [0, 1, 2].map((i) => `${PUSH_KEY_PREFIX}${i}`));
    const result = await deliverPush([event({})], store, async () => 201);
    expect(result).toMatchObject({ subscriptions: 2, unread: 0 });
  });
});

describe('kvPushStore.getMany', () => {
  const config = { accountId: 'conta', namespaceId: 'ns', token: 'segredo' };
  const storeWith = (respond: () => Response) => {
    const fetchImpl = vi.fn(async () => respond());
    return { fetchImpl, store: kvPushStore(config, fetchImpl as unknown as typeof fetch) };
  };

  it('segue o contrato do bulk get: POST com as chaves, valores por chave', async () => {
    const { fetchImpl, store } = storeWith(() =>
      Response.json({ success: true, errors: [], result: { values: { a: '{"v":1}', b: null } } })
    );
    expect([...(await store.getMany(['a', 'b', 'c']))]).toEqual([['a', '{"v":1}']]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/conta/storage/kv/namespaces/ns/bulk/get'
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer segredo',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({ keys: ['a', 'b', 'c'], type: 'text' });
  });

  it('falha ou resposta estranha rejeita, em vez de parecer que não há assinatura', async () => {
    const failed = storeWith(() => new Response('limite', { status: 429 }));
    await expect(failed.store.getMany(['a'])).rejects.toThrow('KV bulk get: HTTP 429');
    for (const body of ['{"result":null}', '{"result":{}}', '{"endpoint":"https://fcm']) {
      const odd = storeWith(() => new Response(body));
      await expect(odd.store.getMany(['a'])).rejects.toThrow(
        /^KV bulk get: resposta fora do formato$/
      );
    }
  });
});

describe('ensureVapidKeys', () => {
  const generate = vi.fn(() => ({ publicKey: 'BNova', privateKey: 'nova' }));

  it('gera e grava o par quando o KV não tem chave', async () => {
    const entries: Record<string, string> = {};
    const store = memoryStore(entries);
    const keys = await ensureVapidKeys(store, generate, new Date(at));
    expect(keys).toEqual({ publicKey: 'BNova', privateKey: 'nova', created: true });
    expect(JSON.parse(entries[PUSH_VAPID_KEY]!)).toEqual({
      v: 1,
      publicKey: 'BNova',
      privateKey: 'nova',
      createdAt: at,
    });
  });

  it('reaproveita o par que já está no KV, sem gerar outro', async () => {
    generate.mockClear();
    const entries = {
      [PUSH_VAPID_KEY]: JSON.stringify({
        v: 1,
        publicKey: 'BVelha',
        privateKey: 'velha',
        createdAt: at,
      }),
    };
    const store = memoryStore(entries);
    const keys = await ensureVapidKeys(store, generate);
    expect(keys).toEqual({ publicKey: 'BVelha', privateKey: 'velha', created: false });
    expect(generate).not.toHaveBeenCalled();
    expect(store.put).not.toHaveBeenCalled();
  });

  it('gera de novo se o que está no KV é ilegível', async () => {
    const entries: Record<string, string> = { [PUSH_VAPID_KEY]: '{quebrado' };
    const keys = await ensureVapidKeys(memoryStore(entries), generate);
    expect(keys.created).toBe(true);
  });
});

describe('avisos do BP-e', () => {
  it('junta as UFs de uma queda do BP-e num aviso só, além do aviso de cada UF', () => {
    const messages = messagesByUf([
      event({ uf: 'MT' }),
      event({ uf: 'AC', document: 'BPe' as NotificationEventDTO['document'] }),
      event({ uf: 'BA', document: 'BPe' as NotificationEventDTO['document'] }),
    ]);
    expect(messages.get('BPE')).toEqual({
      title: 'BP-e fora do ar',
      body: 'BP-e fora do ar: AC, BA. Visto às 14:05 (horário de Brasília).',
      path: 'bpe/',
      tag: 'bpe',
    });
    expect([...messages.keys()].sort()).toEqual(['AC', 'BA', 'BPE', 'MT']);
  });

  it('Nota Técnica de outro documento não avisa quem só quer as do BP-e', () => {
    const nt = (document: string) =>
      event({
        type: 'TECHNICAL_NOTE',
        uf: undefined,
        document: undefined,
        payload: { title: `NT de ${document}`, document },
      });
    expect(messagesByUf([nt('NFe')]).has('BPE_NT')).toBe(false);
    expect(messagesByUf([nt('NFe'), nt('BPe')]).get('BPE_NT')).toMatchObject({
      title: 'BP-e: Nota Técnica nova',
      body: 'NT de BPe',
      path: 'bpe/',
    });
  });
});
