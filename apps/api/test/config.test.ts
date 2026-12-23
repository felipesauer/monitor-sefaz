import { describe, expect, it } from 'vitest';
import { parseTrustProxy } from '../src/config.js';

describe('parseTrustProxy', () => {
  it('desligado por padrão, e com "false" ou 0', () => {
    for (const raw of [undefined, '', ' ', 'false', '0']) expect(parseTrustProxy(raw)).toBe(false);
  });

  it('aceita os endereços dos proxies', () => {
    expect(parseTrustProxy('uniquelocal')).toBe('uniquelocal');
    expect(parseTrustProxy('10.0.0.0/8, 172.18.0.2')).toBe('10.0.0.0/8, 172.18.0.2');
  });

  it('recusa "true" e a quantidade de proxies, que não conferem quem está conectado', () => {
    for (const raw of ['true', '1']) {
      expect(() => parseTrustProxy(raw)).toThrow(`TRUST_PROXY não aceita "${raw}"`);
    }
  });
});
