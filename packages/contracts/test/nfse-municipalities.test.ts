import { describe, expect, it } from 'vitest';
import { nfseMunicipalitiesFileSchema } from '../src/nfse-municipalities.js';

const file = {
  v: 1,
  listDate: '2026-11-24',
  checkedAt: '2026-12-23T12:00:00.000Z',
  sourceUrl: 'https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes/lista.xlsx',
  ufs: {
    BA: [
      ['Aporá', 'inactive', '2026-11-02'],
      ['Muquém do São Francisco', 'issuer', null],
    ],
  },
};

describe('nfseMunicipalitiesFileSchema', () => {
  it('aceita a lista, com e sem data de vigência', () => {
    expect(nfseMunicipalitiesFileSchema.parse(file)).toEqual(file);
  });

  it('recusa versão, data, estado, UF ou fonte fora do formato', () => {
    const ok = (over: object) =>
      nfseMunicipalitiesFileSchema.safeParse({ ...file, ...over }).success;
    expect(ok({ v: 2 })).toBe(false);
    expect(ok({ listDate: '24/11/2026' })).toBe(false);
    expect(ok({ ufs: { BA: [['Aporá', 'talvez', null]] } })).toBe(false);
    expect(ok({ ufs: { BA: [['Aporá', 'active', '02/11/2026']] } })).toBe(false);
    expect(ok({ ufs: { Bahia: [] } })).toBe(false);
    expect(ok({ sourceUrl: 'https://exemplo.com/lista.xlsx' })).toBe(false);
    expect(ok({ sourceUrl: 'javascript:alert(1)' })).toBe(false);
  });
});
