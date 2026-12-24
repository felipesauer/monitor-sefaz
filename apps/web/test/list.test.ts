import { describe, expect, it } from 'vitest';
import { joinList } from '../src/lib/list.js';

describe('joinList', () => {
  it('separa com vírgula e põe "e" antes do último', () => {
    expect(joinList(['BA', 'MT', 'SP'])).toBe('BA, MT e SP');
    expect(joinList(['BA', 'MT', 'SP', 'RJ'])).toBe('BA, MT, SP e RJ');
  });

  it('com dois, só o "e"; com um, ele mesmo; sem nenhum, vazio', () => {
    expect(joinList(['BA', 'MT'])).toBe('BA e MT');
    expect(joinList(['BA'])).toBe('BA');
    expect(joinList([])).toBe('');
  });
});
