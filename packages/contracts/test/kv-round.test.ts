import { describe, it, expect } from 'vitest';
import { decodeKvRound, encodeKvRound } from '../src/kv-round.js';
import { statusSnapshotSchema, summarySchema } from '../src/schemas.js';

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: '2026-12-14T12:00:00Z',
  total: 1,
  operational: 1,
  failing: 0,
  availability: 100,
  avgLatencyMs: 120,
  byDocument: [{ key: 'NFe', total: 1, operational: 1, availability: 100 }],
  byAuthorizer: [{ key: 'SP', total: 1, operational: 1, availability: 100 }],
});

const status = statusSnapshotSchema.parse({
  environment: 'production',
  generatedAt: '2026-12-14T12:00:00Z',
  services: [
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      environment: 'production',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: 'linha 1\nlinha 2',
      latencyMs: 120,
      error: null,
      checkedAt: '2026-12-14T12:00:00Z',
    },
  ],
});

describe('kv-round', () => {
  it('devolve as três partes como texto, mesmo com quebra de linha dentro das strings', () => {
    const history = '{"updatedAt":"2026-12-14T12:00:00Z","segments":{}}';
    const decoded = decodeKvRound(encodeKvRound(summary, status, history));

    expect(decoded).not.toBeNull();
    expect(JSON.parse(decoded!.summary)).toEqual(summary);
    expect(JSON.parse(decoded!.status)).toEqual(status);
    expect(decoded!.history).toBe(history);
  });

  it('recusa um histórico com quebra de linha crua', () => {
    expect(() => encodeKvRound(summary, status, '{\n}')).toThrow();
  });

  it('devolve null para valores fora do formato', () => {
    for (const text of ['', '{}', '{}\n{}', '{}\n{}\n', '\n{}\n{}', '{}\n\n{}', 'a\nb\nc\nd']) {
      expect(decodeKvRound(text)).toBeNull();
    }
  });
});
