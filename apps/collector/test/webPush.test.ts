import { describe, expect, it, vi } from 'vitest';
import {
  PUSH_KEY_PREFIX,
  PUSH_VAPID_KEY,
  type NotificationEventDTO,
} from '@monitor-sefaz/contracts';
import {
  deliverPush,
  ensureVapidKeys,
  messagesByUf,
  ntMessage,
  pushableEvents,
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

const record = (endpoint: string, ufs: string[]) =>
  JSON.stringify({
    v: 1,
    subscription: { endpoint, keys: { p256dh: 'k', auth: 'a' } },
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
      event({ serviceId: 'CTe:MT', document: 'CTe', currentState: 'SLOWDOWN' }),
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
    const send = vi.fn(async (sub: { endpoint: string }) =>
      sub.endpoint.endsWith('/c') ? 410 : 201
    );
    const result = await deliverPush([event({})], store, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(send.mock.calls[0]![1] as string).title).toBe('SEFAZ-MT: NF-e fora do ar');
    expect(result).toEqual({ subscriptions: 4, sent: 1, failed: 0, removed: 1 });
    expect(store.deleted).toEqual([`${PUSH_KEY_PREFIX}c`]);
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
