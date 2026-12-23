import { describe, expect, it, vi } from 'vitest';
import { base64UrlToBytes, loadPushConfig, toggleUf } from '../src/lib/push.js';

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
