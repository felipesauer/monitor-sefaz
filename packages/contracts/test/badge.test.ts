import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import { badgeOf, parseBadgePath, renderBadgeSvg, type BadgeRound } from '../src/index.js';

const AT = Date.parse('2026-12-30T12:00:00.000Z');
const round: BadgeRound = {
  at: AT,
  services: [
    { document: 'NFe', uf: 'MT', state: 'CONTINGENCY' },
    { document: 'CTe', uf: 'MT', state: 'SLOWDOWN' },
    { document: 'NFCe', uf: 'MT', state: 'ERROR' },
  ],
};

describe('badgeOf', () => {
  it('a UF leva o pior estado lido, e um documento leva o dele', () => {
    expect(badgeOf({ uf: 'MT' }, round, AT)).toEqual({ label: 'SEFAZ-MT', state: 'SLOWDOWN' });
    expect(badgeOf({ uf: 'MT', document: DocumentType.NFe }, round, AT)).toEqual({
      label: 'SEFAZ-MT NF-e',
      state: 'CONTINGENCY',
    });
  });

  it('sem rodada ou sem leitura do pedido, "sem dados"', () => {
    expect(badgeOf({ uf: 'MT' }, null, AT).state).toBe('ERROR');
    expect(badgeOf({ uf: 'SP' }, round, AT).state).toBe('ERROR');
    expect(badgeOf({ uf: 'MT', document: DocumentType.NFCe }, round, AT).state).toBe('ERROR');
  });

  it('passados 20 minutos, ou sem hora legível, "desatualizado"', () => {
    expect(badgeOf({ uf: 'MT' }, round, AT + 20 * 60_000).state).toBe('SLOWDOWN');
    expect(badgeOf({ uf: 'MT' }, round, AT + 20 * 60_000 + 1).state).toBe('STALE');
    expect(badgeOf({ uf: 'MT' }, { ...round, at: NaN }, AT).state).toBe('STALE');
  });
});

describe('parseBadgePath', () => {
  it('escape quebrado sai como desconhecido, e não como erro', () => {
    expect(parseBadgePath('/badge/%E0%A4%A.svg')).toBe('UF desconhecida: %E0%A4%A');
    expect(parseBadgePath('/badge/100%/MT.svg')).toBe('documento desconhecido: 100%');
  });
});

describe('renderBadgeSvg', () => {
  it('leva o rótulo e o estado no texto acessível', () => {
    expect(renderBadgeSvg('SEFAZ-MT', 'STALE')).toContain('aria-label="SEFAZ-MT: desatualizado"');
  });
});
