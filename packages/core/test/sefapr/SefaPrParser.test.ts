import { describe, expect, it } from 'vitest';
import { SefaPrParser, mapSefaPrState } from '../../src/sefapr/SefaPrParser.js';
import { ServiceState } from '../../src/domain/types.js';
import { loadFixture } from '../helpers/fixtures.js';

describe('mapSefaPrState', () => {
  it.each([
    ['operational', ServiceState.Operational],
    ['degraded', ServiceState.SlowDown],
    ['paused', ServiceState.SlowDown],
    ['unavailable', ServiceState.Down],
    ['maintenance', ServiceState.Down],
    ['unknown', null],
    ['algo-novo', null],
  ])('mapeia %s', (state, expected) => {
    expect(mapSefaPrState(state)).toBe(expected);
  });
});

describe('SefaPrParser', () => {
  const parser = new SefaPrParser();

  it('lê os autorizadores do BP-e com o cStat real', () => {
    const statuses = parser.parse(loadFixture('sefapr-bpe.json'), 'BPE', 1);

    expect(statuses.map((s) => s.authorizerId)).toEqual(['MG', 'MS', 'MT', 'PR', 'SP', 'SVRS']);
    expect(statuses[4]).toEqual({
      authorizerId: 'SP',
      state: ServiceState.Operational,
      cStat: 107,
      updatedAt: '2026-12-17T20:14:08.366Z',
    });
  });

  it('dá cStat nulo quando o autorizador não respondeu', () => {
    const json = JSON.stringify({
      document: 'BPE',
      environment: 1,
      authorizers: [
        {
          authorizerId: 'SP',
          state: 'unavailable',
          cstat: null,
          updatedAt: '2026-12-17T20:14:08Z',
        },
      ],
    });

    expect(parser.parse(json, 'BPE', 1)[0]).toMatchObject({
      state: ServiceState.Down,
      cStat: null,
    });
  });

  it('descarta só o autorizador fora do formato', () => {
    const json = JSON.stringify({
      document: 'BPE',
      environment: 1,
      authorizers: [
        {
          authorizerId: 'SP',
          state: 'operational',
          cstat: '107',
          updatedAt: '2026-12-17T20:14:08Z',
        },
        { authorizerId: 'MG', state: 7 },
      ],
    });

    expect(parser.parse(json, 'BPE', 1).map((s) => s.authorizerId)).toEqual(['SP']);
  });

  it('recusa a resposta de outro documento', () => {
    expect(() => parser.parse(loadFixture('sefapr-nf3e.json'), 'BPE', 1)).toThrow(
      /NF3E em vez de BPE/
    );
  });

  it.each([[''], ['  '], ['107a']])('dá cStat nulo para o cstat %j', (cstat) => {
    const json = JSON.stringify({
      document: 'BPE',
      environment: 1,
      authorizers: [
        { authorizerId: 'SP', state: 'unavailable', cstat, updatedAt: '2026-12-17T20:14:08Z' },
      ],
    });

    expect(parser.parse(json, 'BPE', 1)[0]?.cStat).toBeNull();
  });

  it('recusa a resposta de outro ambiente', () => {
    const homologacao = loadFixture('sefapr-bpe.json').replace(
      '"environment":1',
      '"environment":2'
    );

    expect(() => parser.parse(homologacao, 'BPE', 1)).toThrow(/ambiente 2 em vez de 1/);
  });

  it('recusa a resposta fora do formato', () => {
    expect(() => parser.parse('{"statusCode":429}', 'BPE', 1)).toThrow(/formato inesperado/);
  });
});
