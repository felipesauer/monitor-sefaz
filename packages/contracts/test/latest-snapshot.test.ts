import { describe, it, expect } from 'vitest';
import {
  LATEST_SNAPSHOT_KEY,
  decodeLatestSnapshot,
  encodeLatestSnapshot,
} from '../src/latest-snapshot.js';
import { statusSnapshotSchema, summarySchema } from '../src/schemas.js';

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: '2026-12-12T12:00:00Z',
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
  generatedAt: '2026-12-12T12:00:00Z',
  services: [
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      environment: 'production',
      state: 'OPERATIONAL',
      cStat: 107,
      // Quebra de linha dentro de uma string: não pode virar separador.
      xMotivo: 'Serviço em operação\nlinha 2',
      latencyMs: 120,
      error: null,
      checkedAt: '2026-12-12T12:00:00Z',
    },
  ],
});

describe('encodeLatestSnapshot', () => {
  it('usa uma chave versionada, separada da do histórico', () => {
    expect(LATEST_SNAPSHOT_KEY).toBe('latest:v1');
  });

  it('gera um valor que decodeLatestSnapshot separa de volta nos dois JSONs', () => {
    const decoded = decodeLatestSnapshot(encodeLatestSnapshot(summary, status));
    expect(decoded).not.toBeNull();
    expect(JSON.parse(decoded!.summary)).toEqual(summary);
    expect(JSON.parse(decoded!.status)).toEqual(status);
  });

  it('tem exatamente uma quebra de linha, mesmo com \\n dentro de strings', () => {
    const encoded = encodeLatestSnapshot(summary, status);
    expect(encoded.split('\n')).toHaveLength(2);
  });
});

describe('decodeLatestSnapshot', () => {
  it('devolve null para um valor sem separador', () => {
    expect(decodeLatestSnapshot('{"a":1}')).toBeNull();
  });

  it('devolve null quando falta uma das partes', () => {
    expect(decodeLatestSnapshot('\n{"a":1}')).toBeNull();
    expect(decodeLatestSnapshot('{"a":1}\n')).toBeNull();
  });
});
