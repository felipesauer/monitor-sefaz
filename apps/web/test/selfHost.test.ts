import { describe, expect, it } from 'vitest';
import { isSelfHosted } from '../src/lib/selfHost.js';

describe('isSelfHosted', () => {
  it('é a instalação em que a API responde no endereço do próprio site', () => {
    expect(isSelfHosted('/')).toBe(true);
    expect(isSelfHosted(`${window.location.origin}/`)).toBe(true);
  });

  it('não é o site público, nem o site só com arquivos', () => {
    expect(isSelfHosted('https://worker.example')).toBe(false);
    expect(isSelfHosted('')).toBe(false);
    expect(isSelfHosted(undefined)).toBe(false);
  });
});
