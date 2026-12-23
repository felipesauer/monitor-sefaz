import { describe, expect, it } from 'vitest';
import { normalizeServiceId } from '../src/index.js';

describe('normalizeServiceId', () => {
  it('acerta a caixa do documento e da UF', () => {
    expect(normalizeServiceId('nfe:sp')).toBe('NFe:SP');
    expect(normalizeServiceId('NFCOM:mt')).toBe('NFCom:MT');
    expect(normalizeServiceId('CTe:MG')).toBe('CTe:MG');
  });

  it('não inventa serviço: o que não conhece continua desconhecido', () => {
    expect(normalizeServiceId('xyz:sp')).toBe('xyz:SP');
    expect(normalizeServiceId('nfe')).toBe('nfe');
    expect(normalizeServiceId('nfe:sp:x')).toBe('NFe:SP:X');
  });
});
