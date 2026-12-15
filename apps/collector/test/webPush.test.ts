import { describe, expect, it, vi } from 'vitest';
import { PUSH_KEY_PREFIX, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import { deliverPush, messagesByUf, pushableEvents, type PushStore } from '../src/webPush.js';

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
