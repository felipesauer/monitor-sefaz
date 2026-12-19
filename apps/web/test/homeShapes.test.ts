import {
  resilientStatusSnapshotSchema,
  statusSnapshotSchema,
  summarySchema,
  technicalNotesFileSchema,
} from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  asStatusSnapshot,
  asSummary,
  asTechnicalNotes,
  readStatusSnapshot,
} from '../src/lib/homeShapes.js';

const service = {
  id: 'NFe:SP',
  document: 'NFe',
  uf: 'SP',
  authorizer: 'SP',
  environment: 'production',
  state: 'OPERATIONAL',
  cStat: 107,
  xMotivo: 'Serviço em operação',
  latencyMs: 120,
  latencyKind: 'server',
  latencyFrom: 'sao-paulo',
  source: 'svrs',
  error: null,
  checkedAt: '2026-12-15T22:00:00.000Z',
  sourceCheckedAt: '18:59:00',
};

const summary = {
  environment: 'production',
  generatedAt: '2026-12-15T22:00:00.000Z',
  total: 10,
  operational: 9,
  failing: 1,
  availability: 0.9,
  avgLatencyMs: null,
  byDocument: [{ key: 'NFe', total: 10, operational: 9, availability: 0.9 }],
  byAuthorizer: [{ key: 'SP', total: 10, operational: 9, availability: 0.9 }],
  sources: [
    {
      source: 'svrs',
      official: true,
      collected: 10,
      expected: 10,
      coverage: 1,
      degraded: false,
    },
  ],
};

const notes = {
  updatedAt: '2026-12-15T22:00:00.000Z',
  notes: [
    {
      title: 'NT 2026.001',
      link: null,
      firstSeenAt: '2026-12-01T00:00:00.000Z',
      document: 'NFe',
      publishedAt: '2026-11-30',
    },
    { title: 'NT antiga', link: 'https://exemplo', firstSeenAt: '2026-01-01T00:00:00.000Z' },
  ],
};

/** Valores que quebram cada tipo de campo. */
const WRONG: unknown[] = [undefined, null, 1, 'x', true, [], {}, Number.NaN];

/** Cada variante do objeto com um campo trocado por um valor de outro tipo. */
function mutations(base: Record<string, unknown>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const key of Object.keys(base)) {
    for (const value of WRONG) out.push({ ...base, [key]: value });
  }
  return out;
}

const accepts = (fn: () => unknown) => {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
};

describe('conferência da home sem Zod', () => {
  it('aceita um serviço como o schema, campo a campo', () => {
    for (const variant of [service, ...mutations(service)]) {
      const raw = { environment: 'production', generatedAt: 'agora', services: [variant] };
      const zod = resilientStatusSnapshotSchema.parse(raw).services.length;
      expect(readStatusSnapshot(raw)?.services.length, JSON.stringify(variant)).toBe(zod);
      expect(
        accepts(() => asStatusSnapshot(raw)),
        JSON.stringify(variant)
      ).toBe(statusSnapshotSchema.safeParse(raw).success);
    }
  });

  it('descarta só o serviço inválido e recusa o snapshot fora do formato', () => {
    const raw = {
      environment: 'production',
      generatedAt: 'agora',
      services: [service, { ...service, state: 'NOVO' }],
    };
    expect(readStatusSnapshot(raw)?.services).toEqual([service]);
    expect(() => asStatusSnapshot(raw)).toThrow();
    expect(readStatusSnapshot({ ...raw, services: 'x' })).toBeNull();
    expect(readStatusSnapshot(null)).toBeNull();
  });

  it('mantém o serviço e o resumo quando a coleta traz uma fonte nova', () => {
    const raw = {
      environment: 'production',
      generatedAt: 'agora',
      services: [{ ...service, source: 'fonte-nova' }],
    };
    const withNewSource = {
      ...summary,
      sources: [...summary.sources, { ...summary.sources[0]!, source: 'fonte-nova' }],
    };

    expect(asStatusSnapshot(raw).services).toEqual(
      resilientStatusSnapshotSchema.parse(raw).services
    );
    expect(asStatusSnapshot(raw).services[0]?.source).toBeUndefined();
    expect(asSummary(withNewSource)).toEqual(summarySchema.parse(withNewSource));
    expect(asSummary(withNewSource).sources?.map((s) => s.source)).toEqual(['svrs']);
  });

  it('aceita o resumo como o schema', () => {
    const variants = [
      summary,
      { ...summary, sources: undefined },
      ...mutations(summary),
      ...mutations(summary.byDocument[0]!).map((g) => ({ ...summary, byDocument: [g] })),
      ...mutations(summary.sources[0]!).map((s) => ({ ...summary, sources: [s] })),
    ];
    for (const variant of variants) {
      expect(
        accepts(() => asSummary(variant)),
        JSON.stringify(variant)
      ).toBe(summarySchema.safeParse(variant).success);
    }
  });

  it('aceita as Notas Técnicas como o schema', () => {
    const variants = [
      notes,
      ...mutations(notes),
      ...mutations(notes.notes[0]!).map((n) => ({ ...notes, notes: [n] })),
    ];
    for (const variant of variants) {
      expect(
        accepts(() => asTechnicalNotes(variant)),
        JSON.stringify(variant)
      ).toBe(technicalNotesFileSchema.safeParse(variant).success);
    }
  });
});
