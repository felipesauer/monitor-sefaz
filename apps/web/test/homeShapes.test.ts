import {
  incidentArchiveSchema,
  maintenanceFileSchema,
  resilientStatusSnapshotSchema,
  statusSnapshotSchema,
  technicalNotesFileSchema,
} from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  asIncidentArchive,
  asMaintenance,
  asStatusSnapshot,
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

const notice = {
  title: 'Manutenção Data Center SVRS',
  link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/2944',
  agency: 'SVRS',
  documents: ['NFe'],
  publishedAt: '2026-12-24',
};
const outage = {
  ...notice,
  id: '2944-20261227',
  text: 'Será executada',
  date: '2026-12-27',
  start: '2026-12-27T10:00:00.000Z',
  end: null,
};
const maintenance = {
  updatedAt: '2026-12-24T12:00:00.000Z',
  window: {
    status: 'clear',
    text: 'Não há manutenção',
    sunday: '2026-12-27',
    readAt: '2026-12-24T12:00:00.000Z',
  },
  outages: [outage],
  notices: [notice],
};

const run = {
  id: 'NFe:MT',
  authorizer: 'MT',
  state: 'DOWN',
  start: '2026-12-20T13:10:00.000Z',
  end: '2026-12-20T13:35:00.000Z',
};
const archive = {
  v: 1,
  since: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-24T12:00:00.000Z',
  runs: [run, { ...run, end: null }],
  readSince: { 'BPe:SP': '2026-12-10T00:00:00.000Z' },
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

  it('mantém o serviço quando a coleta traz uma fonte nova', () => {
    const raw = {
      environment: 'production',
      generatedAt: 'agora',
      services: [{ ...service, source: 'fonte-nova' }],
    };

    expect(asStatusSnapshot(raw).services).toEqual(
      resilientStatusSnapshotSchema.parse(raw).services
    );
    expect(asStatusSnapshot(raw).services[0]?.source).toBeUndefined();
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

  it('aceita as paradas anunciadas como o schema', () => {
    const variants = [
      maintenance,
      ...mutations(maintenance),
      ...mutations(maintenance.window).map((window) => ({ ...maintenance, window })),
      ...mutations(outage).map((o) => ({ ...maintenance, outages: [o] })),
      ...mutations(notice).map((n) => ({ ...maintenance, notices: [n] })),
    ];
    for (const variant of variants) {
      expect(
        accepts(() => asMaintenance(variant)),
        JSON.stringify(variant)
      ).toBe(maintenanceFileSchema.safeParse(variant).success);
    }
  });

  it('aceita o arquivo de ocorrências como o schema', () => {
    const variants = [
      archive,
      ...mutations(archive),
      ...mutations(run).map((r) => ({ ...archive, runs: [r] })),
      ...mutations({ ...run, lastReadAt: run.start }).map((r) => ({ ...archive, runs: [r] })),
      ...mutations({ a: 'x' }).map((readSince) => ({ ...archive, readSince })),
    ];
    for (const variant of variants) {
      expect(
        accepts(() => asIncidentArchive(variant)),
        JSON.stringify(variant)
      ).toBe(incidentArchiveSchema.safeParse(variant).success);
    }
  });
});
