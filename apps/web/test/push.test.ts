import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  base64UrlToBytes,
  disablePush,
  enablePush,
  loadPushConfig,
  PushLimitError,
  PushStorageError,
  renewPush,
  storedUfs,
  toggleUf,
} from '../src/lib/push.js';

describe('push', () => {
  it('liga e desliga UFs mantendo a lista ordenada e sem repetir', () => {
    expect(toggleUf(['SP'], 'MT', true)).toEqual(['MT', 'SP']);
    expect(toggleUf(['MT', 'SP'], 'MT', true)).toEqual(['MT', 'SP']);
    expect(toggleUf(['MT', 'SP'], 'SP', false)).toEqual(['MT']);
  });

  it('converte a chave VAPID base64url em bytes', () => {
    expect([...base64UrlToBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
  });

  it('usa a chave do build quando ela existe, sem perguntar ao Worker', async () => {
    const fetchImpl = vi.fn();
    const config = await loadPushConfig(fetchImpl as unknown as typeof fetch, {
      apiBase: 'https://w.example/',
      publicKey: 'BEnv',
      base: '/monitor-sefaz/',
    });
    expect(config).toEqual({
      apiBase: 'https://w.example',
      publicKey: 'BEnv',
      base: '/monitor-sefaz/',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('busca a chave no Worker quando o build não tem', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ publicKey: 'BKv' }));
    const config = await loadPushConfig(fetchImpl as unknown as typeof fetch, {
      apiBase: 'https://w.example',
    });
    expect(fetchImpl).toHaveBeenCalledWith('https://w.example/push/key');
    expect(config).toMatchObject({ publicKey: 'BKv', base: '/' });
  });

  it('sem Worker ou sem chave, não oferece avisos', async () => {
    const notFound = vi.fn(async () => new Response('{}', { status: 404 }));
    expect(await loadPushConfig(notFound as unknown as typeof fetch, {})).toBeNull();
    expect(
      await loadPushConfig(notFound as unknown as typeof fetch, { apiBase: 'https://w.example' })
    ).toBeNull();
  });

  it('com o Worker fora do ar, lança: não é o mesmo que não ter avisos', async () => {
    const env = { apiBase: 'https://w.example' };
    const broken = vi.fn(async () => new Response('fora', { status: 503 }));
    await expect(loadPushConfig(broken as unknown as typeof fetch, env)).rejects.toThrow('503');
    const offline = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(loadPushConfig(offline as unknown as typeof fetch, env)).rejects.toThrow('fetch');
  });
});

describe('assinatura deste navegador', () => {
  const DAY = 86_400_000;
  const NOW = Date.parse('2026-12-23T12:00:00Z');
  const env = { apiBase: 'https://w.example', base: '/' };
  const config = { ...env, publicKey: 'AQID' };
  const unsubscribe = vi.fn(async () => true);
  const subscription = {
    endpoint: 'https://push.example/1',
    toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe,
  };
  const getSubscription = vi.fn();
  const subscribe = vi.fn(async () => subscription);
  const fetchMock = vi.fn();
  const LIMIT = 'limite de hoje atingido; tente amanhã';

  const turnOn = (...ufs: string[]) =>
    localStorage.setItem('monitor-sefaz:push-ufs', JSON.stringify(ufs));

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getSubscription.mockResolvedValue(subscription);
    fetchMock.mockImplementation(async () => Response.json({ changed: false }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { requestPermission: async () => 'granted' });
    const reg = { pushManager: { getSubscription, subscribe } };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => reg, register: async () => reg, ready: reg },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    localStorage.clear();
  });

  it('renova com os assuntos guardados, no máximo uma vez por dia', async () => {
    turnOn('MT', 'NT');
    await renewPush(NOW, env);
    await renewPush(NOW + DAY - 1, env);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://w.example/push/subscribe');
    expect(JSON.parse(init.body)).toEqual({
      subscription: subscription.toJSON(),
      ufs: ['MT', 'NT'],
    });
    await renewPush(NOW + DAY, env);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('não pede nada sem assunto guardado, sem assinatura ou sem Worker', async () => {
    await renewPush(NOW, env);
    turnOn('MT');
    await renewPush(NOW, { base: '/' });
    getSubscription.mockResolvedValue(null);
    await renewPush(NOW, env);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('se a renovação falha, não lança, mantém os avisos e tenta na próxima visita', async () => {
    turnOn('MT');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(renewPush(NOW, env)).resolves.toBeUndefined();
    expect(storedUfs()).toEqual(['MT']);
    await renewPush(NOW + 60_000, env);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['com 429', async () => Response.json({ error: LIMIT }, { status: 429 })],
    ['sem rede', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('desliga no navegador %s', async (_name, reply) => {
    turnOn('MT');
    fetchMock.mockImplementation(reply);
    await expect(disablePush(config, 'MT')).resolves.toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(storedUfs()).toEqual([]);
  });

  it('com outro estado ligado, não cancela a assinatura nem finge que desligou', async () => {
    turnOn('MT', 'SP');
    fetchMock.mockImplementation(async () => Response.json({ error: LIMIT }, { status: 429 }));
    await expect(disablePush(config, 'MT')).rejects.toThrow(LIMIT);
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(storedUfs()).toEqual(['MT', 'SP']);
  });

  it('ao ligar com o limite atingido, lança o motivo que o Worker deu', async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: LIMIT }, { status: 429 }));
    const attempt = enablePush(config, 'MT');
    await expect(attempt).rejects.toBeInstanceOf(PushLimitError);
    await expect(attempt).rejects.toThrow(LIMIT);
    expect(storedUfs()).toEqual([]);
  });

  it('ao ligar mais um estado e falhar, volta a lista anterior', async () => {
    turnOn('SP');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(enablePush(config, 'MT')).rejects.toThrow('Failed to fetch');
    expect(storedUfs()).toEqual(['SP']);
  });

  it('sem poder gravar no localStorage, não assina nada e diz por quê', async () => {
    getSubscription.mockResolvedValue(null);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('cota cheia', 'QuotaExceededError');
    });
    const attempt = enablePush(config, 'MT');
    await expect(attempt).rejects.toBeInstanceOf(PushStorageError);
    await expect(attempt).rejects.toThrow('não deixou guardar a escolha');
    setItem.mockRestore();
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storedUfs()).toEqual([]);
  });
});
