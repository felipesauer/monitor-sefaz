import { describe, expect, it } from 'vitest';
import type { NfseMunicipalitiesFileDTO } from '@monitor-sefaz/contracts';
import {
  buildMunicipalityIndex,
  operationInfo,
  searchMunicipalities,
  type Municipality,
} from '../src/lib/nfseMunicipalities.js';

const file: NfseMunicipalitiesFileDTO = {
  v: 1,
  listDate: '2026-11-24',
  checkedAt: '2026-12-23T12:00:00.000Z',
  sourceUrl: 'https://www.gov.br/nfse/lista.xlsx',
  ufs: {
    AM: [['Fonte Boa', 'inactive', '2026-11-02']],
    MA: [['São Luís', 'issuer', '2025-12-01']],
    PI: [
      ['Bom Jesus', 'issuer', '2026-01-01'],
      ['Santa Rosa do Piauí', 'issuer', '2026-01-01'],
    ],
    RN: [
      ['Bom Jesus', 'active', '2026-01-01'],
      ["Olho d'Água do Borges", 'active', '2026-01-01'],
    ],
    RO: [["Alvorada D'Oeste", 'active', '2026-01-01']],
    SP: [
      ['Bom Jesus dos Perdões', 'active', '2026-01-01'],
      ['Santa Bárbara d’Oeste', 'active', '2026-01-01'],
      ['SAO LUIZ DO PARAITINGA', 'issuer', '2023-07-14'],
      ['São Bom Jesus', 'active', null],
    ],
  },
};
const index = buildMunicipalityIndex(file);
const names = (text: string, uf?: string) =>
  searchMunicipalities(index, text, uf).map((m) => `${m.name}/${m.uf}`);

describe('searchMunicipalities', () => {
  it('acha sem acento e sem maiúscula, com o nome igual na frente', () => {
    expect(names('BOM JESUS')).toEqual([
      'Bom Jesus/PI',
      'Bom Jesus/RN',
      'Bom Jesus dos Perdões/SP',
      'São Bom Jesus/SP',
    ]);
    expect(names('são luís')).toEqual(['São Luís/MA']);
  });

  it('separa os homônimos pelo estado, no filtro ou junto do nome', () => {
    expect(names('bom jesus', 'RN')).toEqual(['Bom Jesus/RN']);
    expect(names('Bom Jesus - PI')).toEqual(['Bom Jesus/PI']);
    expect(names('bom jesus (rio grande do norte)')).toEqual(['Bom Jesus/RN']);
  });

  it('casa o começo de qualquer palavra, mas não o meio', () => {
    expect(names('jesus')).toHaveLength(4);
    expect(names('esus')).toEqual([]);
  });

  it('aceita o apóstrofo escrito de outro jeito e a grafia que se confunde', () => {
    expect(names('olho dagua')).toEqual(["Olho d'Água do Borges/RN"]);
    expect(names('alvorada doeste')).toEqual(["Alvorada D'Oeste/RO"]);
    expect(names("santa barbara d'oeste")).toEqual(['Santa Bárbara d’Oeste/SP']);
    expect(names('São Luís do Paraitinga')).toEqual(['SAO LUIZ DO PARAITINGA/SP']);
  });

  it('com menos de duas letras, ou só pontuação, não busca', () => {
    expect(names('b')).toEqual([]);
    expect(names('...')).toEqual([]);
    expect(names('')).toEqual([]);
  });
});

describe('operationInfo', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  const city = (over: Partial<Municipality>): Municipality => ({
    name: 'X',
    uf: 'SP',
    ufName: 'São Paulo',
    status: 'active',
    since: '2026-01-01',
    ...over,
  });

  it('convênio ativo com a vigência já começada está em operação', () => {
    expect(operationInfo(city({}), now)).toEqual({
      operating: true,
      answer: 'Sim, desde 01/01/2026',
    });
  });

  it('convênio não ativo não opera, mesmo com a data prevista já passada', () => {
    const info = operationInfo(city({ status: 'inactive', since: '2026-11-02' }), now);
    expect(info).toMatchObject({ operating: false, answer: 'Ainda não' });
    expect(info.detail).toContain('O início estava previsto para 02/11/2026.');
    expect(operationInfo(city({ status: 'inactive', since: null }), now).detail).not.toContain(
      'previsto'
    );
  });

  it('a vigência que ainda vai começar vale a partir do dia dela, em Brasília', () => {
    const later = city({ since: '2026-12-24' });
    expect(operationInfo(later, now)).toEqual({
      operating: false,
      answer: 'Ainda não. Começa em 24/12/2026',
    });
    expect(operationInfo(later, Date.parse('2026-12-24T02:59:00Z')).operating).toBe(false);
    expect(operationInfo(later, Date.parse('2026-12-24T03:00:00Z')).operating).toBe(true);
  });

  it('sem data na lista, diz isso', () => {
    expect(operationInfo(city({ since: null }), now)).toEqual({
      operating: true,
      answer: 'Sim, mas a lista não diz desde quando',
    });
  });
});
