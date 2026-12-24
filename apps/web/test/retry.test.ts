import { describe, expect, it, vi } from 'vitest';
import { retryOnce } from '../src/lib/retry.js';

describe('retryOnce', () => {
  it('tenta de novo uma vez, e só uma', async () => {
    const once = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue('ok');
    expect(await retryOnce(once, 0)).toBe('ok');
    const never = vi.fn().mockRejectedValue(new Error('rede'));
    await expect(retryOnce(never, 0)).rejects.toThrow('rede');
    expect(never).toHaveBeenCalledTimes(2);
  });
});

describe('loadSchemas', () => {
  it('uma falha ao baixar não fica guardada', async () => {
    vi.resetModules();
    let fail = true;
    vi.doMock('../src/api/schemas.js', () => {
      if (fail) throw new Error('rede');
      return { ok: true };
    });
    const { loadSchemas } = await import('../src/api/loadSchemas.js');
    await expect(loadSchemas()).rejects.toThrow();
    fail = false;
    await expect(loadSchemas()).resolves.toMatchObject({ ok: true });
    vi.doUnmock('../src/api/schemas.js');
  });
});
