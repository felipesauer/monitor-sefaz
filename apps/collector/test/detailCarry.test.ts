import { describe, expect, it } from 'vitest';
import type { AuthorizerDetailDTO, DetailSnapshotDTO } from '@monitor-sefaz/contracts';
import { carryDetails, parsePreviousDetails } from '../src/detailCarry.js';

function detail(authorizer: string, extra: Partial<AuthorizerDetailDTO> = {}): AuthorizerDetailDTO {
  return {
    document: 'NFe',
    authorizer,
    environment: 'production',
    source: 'svrs',
    ufs: [authorizer],
    operations: [{ operation: 'WS Autorizacao', state: 'OPERATIONAL', cStat: 107 }],
    ...extra,
  } as AuthorizerDetailDTO;
}

const prev: DetailSnapshotDTO = {
  generatedAt: '2026-12-15T20:00:00.000Z',
  authorizers: [detail('SVRS'), detail('SP'), detail('MG')],
};

describe('carryDetails', () => {
  it('mantém da coleta anterior quem não foi lido agora, marcado com readAt', () => {
    const r = carryDetails([detail('SVRS')], prev, '2026-12-15T20:05:00.000Z');
    expect(r.fresh).toBe(1);
    expect(r.carried).toBe(2);
    expect(r.file.authorizers.map((d) => d.authorizer)).toEqual(['SVRS', 'SP', 'MG']);
    expect(r.file.authorizers[0]!.readAt).toBeUndefined();
    expect(r.file.authorizers[1]!.readAt).toBe('2026-12-15T20:00:00.000Z');
  });

  it('preserva o readAt original numa segunda rodada sem leitura', () => {
    const second = carryDetails([detail('SVRS')], prev, '2026-12-15T20:05:00.000Z').file;
    const third = carryDetails([detail('SVRS')], second, '2026-12-15T20:10:00.000Z');
    expect(third.file.authorizers[1]!.readAt).toBe('2026-12-15T20:00:00.000Z');
  });

  it('descarta a leitura anterior depois de 30 minutos', () => {
    const r = carryDetails([detail('SVRS')], prev, '2026-12-15T20:31:00.000Z');
    expect(r.carried).toBe(0);
    expect(r.file.authorizers).toHaveLength(1);
  });

  it('a leitura nova sempre ganha da anterior', () => {
    const old = { ...prev, authorizers: [detail('SP', { readAt: '2026-12-15T19:58:00.000Z' })] };
    const r = carryDetails([detail('SP')], old, '2026-12-15T20:05:00.000Z');
    expect(r.carried).toBe(0);
    expect(r.file.authorizers[0]!.readAt).toBeUndefined();
  });

  it('separa ambiente e documento', () => {
    const homolog = detail('SP', { environment: 'homologation' } as Partial<AuthorizerDetailDTO>);
    const r = carryDetails(
      [detail('SP')],
      { ...prev, authorizers: [homolog] },
      '2026-12-15T20:05:00.000Z'
    );
    expect(r.carried).toBe(1);
  });
});

describe('parsePreviousDetails', () => {
  it('ignora arquivo ausente ou quebrado', () => {
    expect(parsePreviousDetails(null)).toBeNull();
    expect(parsePreviousDetails({ generatedAt: 1 })).toBeNull();
    expect(parsePreviousDetails(prev)).not.toBeNull();
  });
});
