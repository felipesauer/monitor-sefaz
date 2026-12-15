import { describe, expect, it } from 'vitest';
import { base64UrlToBytes, toggleUf } from '../src/lib/push.js';

describe('push', () => {
  it('liga e desliga UFs mantendo a lista ordenada e sem repetir', () => {
    expect(toggleUf(['SP'], 'MT', true)).toEqual(['MT', 'SP']);
    expect(toggleUf(['MT', 'SP'], 'MT', true)).toEqual(['MT', 'SP']);
    expect(toggleUf(['MT', 'SP'], 'SP', false)).toEqual(['MT']);
  });

  it('converte a chave VAPID base64url em bytes', () => {
    expect([...base64UrlToBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
  });
});
