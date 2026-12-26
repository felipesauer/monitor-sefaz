import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  DocumentType,
  documentTypeSchema,
  statusQuerySchema,
  statusListQuerySchema,
  historyPeriodSchema,
  historyPointSchema,
  isKnownStatusSource,
  notificationEventSchema,
  summarySchema,
  resilientStatusSnapshotSchema,
  statusSnapshotSchema,
  technicalNoteSchema,
} from '../src/schemas.js';
import { PERIOD_MS } from '../src/compact-history.js';

function service(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'NFe:SP',
    document: 'NFe',
    uf: 'SP',
    authorizer: 'SVRS',
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: null,
    latencyMs: 0,
    error: null,
    checkedAt: '2026-06-29T12:00:00Z',
    ...over,
  };
}

describe('statusQuerySchema', () => {
  it('mantém os filtros opcionais e o ambiente padrão', () => {
    expect(statusQuerySchema.parse({})).toEqual({ env: 'production' });
    expect(statusQuerySchema.parse({ env: 'homologation', uf: 'MT', document: 'NFe' })).toEqual({
      env: 'homologation',
      uf: 'MT',
      document: DocumentType.NFe,
    });
  });

  it.each(Object.values(DocumentType))('normaliza o documento %s só na query', (document) => {
    const raw = ` ${document.slice(0, -1).toLowerCase()}-${document.slice(-1).toLowerCase()} `;
    expect(statusQuerySchema.parse({ document: raw, uf: ' mt ' })).toEqual({
      env: 'production',
      document,
      uf: 'MT',
    });
    expect(documentTypeSchema.safeParse(raw).success).toBe(false);
  });

  it('recusa filtros não textuais, sem ignorá-los', () => {
    expect(statusQuerySchema.safeParse({ uf: ['MT', 'SP'] }).success).toBe(false);
    expect(statusQuerySchema.safeParse({ document: 1 }).success).toBe(false);
  });
});

describe('statusListQuerySchema', () => {
  it('mantém o ambiente padrão e normaliza filtros únicos em listas', () => {
    expect(statusListQuerySchema.parse({})).toEqual({ env: 'production' });
    expect(
      statusListQuerySchema.parse({ env: 'homologation', uf: 'mt', document: 'nf-e' })
    ).toEqual({
      env: 'homologation',
      uf: ['MT'],
      document: [DocumentType.NFe],
    });
  });

  it('combina vírgulas e parâmetros repetidos sem duplicar os valores', () => {
    expect(
      statusListQuerySchema.parse({ uf: ['sp, mg', 'SP'], document: ['nfe,cte', 'NF-e'] })
    ).toEqual({
      env: 'production',
      uf: ['SP', 'MG'],
      document: [DocumentType.NFe, DocumentType.CTe],
    });
  });

  it.each([
    { uf: [] },
    { uf: ['SP', 10] },
    { document: 10 },
    { document: ['nfe', ''] },
    { uf: 'SP,XX' },
  ])('recusa filtros inválidos: %j', (query) => {
    expect(statusListQuerySchema.safeParse(query).success).toBe(false);
  });

  it('preserva a validação do ambiente', () => {
    expect(statusListQuerySchema.safeParse({ env: 'xyz', uf: 'SP,MG' }).success).toBe(false);
  });
});

describe('resilientStatusSnapshotSchema', () => {
  it('descarta o service inválido e mantém os válidos', () => {
    const snapshot = {
      environment: 'production',
      generatedAt: '2026-06-29T12:00:00Z',
      services: [
        service({ id: 'NFe:SP' }),
        service({ id: 'NFe:RJ', state: 'MAINTENANCE' }), // estado desconhecido
        service({ id: 'NFe:MG' }),
      ],
    };
    // o schema estrito derrubaria o snapshot inteiro
    expect(() => statusSnapshotSchema.parse(snapshot)).toThrow();
    // o resiliente mantém os 2 válidos
    const parsed = resilientStatusSnapshotSchema.parse(snapshot);
    expect(parsed.services.map((s) => s.id)).toEqual(['NFe:SP', 'NFe:MG']);
  });

  it('mantém todos quando todos são válidos', () => {
    const snapshot = {
      environment: 'production',
      generatedAt: '2026-06-29T12:00:00Z',
      services: [service({ id: 'NFe:SP' }), service({ id: 'NFe:RJ' })],
    };
    expect(resilientStatusSnapshotSchema.parse(snapshot).services).toHaveLength(2);
  });

  it('falha quando a estrutura externa é inválida (services não é array)', () => {
    const bad = { environment: 'production', generatedAt: 'x', services: 'nope' };
    expect(resilientStatusSnapshotSchema.safeParse(bad).success).toBe(false);
  });
});

describe('historyPeriodSchema', () => {
  it('aceita a janela de 6h, além de 24h e 72h', () => {
    expect(historyPeriodSchema.options).toEqual(['6h', '24h', '72h']);
    expect(PERIOD_MS['6h']).toBe(6 * 60 * 60 * 1000);
  });

  it('recusa um período fora da lista', () => {
    expect(historyPeriodSchema.safeParse('1h').success).toBe(false);
  });
});

describe('technicalNoteSchema', () => {
  it('aceita a nota antiga, sem documento nem data de publicação', () => {
    const old = { title: 'NT 2024.001', link: null, firstSeenAt: '2026-07-10T00:00:00.000Z' };
    expect(technicalNoteSchema.parse(old)).toEqual(old);
  });

  it('aceita documento e data de publicação', () => {
    const note = {
      title: 'Nota Técnica BP-e 2026.006',
      link: 'https://x/nt',
      firstSeenAt: '2026-12-07T00:00:00.000Z',
      document: 'BPe',
      publishedAt: '2026-12-07',
    };
    expect(technicalNoteSchema.parse(note)).toEqual(note);
  });

  it('recusa documento fora do catálogo', () => {
    expect(() =>
      technicalNoteSchema.parse({
        title: 'NT',
        link: null,
        firstSeenAt: '2026-12-07T00:00:00.000Z',
        document: 'NFAg',
      })
    ).toThrow();
  });
});

describe('fonte desconhecida (tolerant reader)', () => {
  const summary = (sources: unknown[]): Record<string, unknown> => ({
    environment: 'production',
    generatedAt: '2026-06-29T12:00:00Z',
    total: 1,
    operational: 1,
    failing: 0,
    availability: 100,
    avgLatencyMs: null,
    byDocument: [],
    byAuthorizer: [],
    sources,
  });
  const health = (source: unknown): Record<string, unknown> => ({
    source,
    official: true,
    collected: 1,
    expected: 1,
    coverage: 1,
    degraded: false,
  });

  it('reconhece só as fontes do contrato', () => {
    expect(isKnownStatusSource('svrs')).toBe(true);
    expect(isKnownStatusSource('fonte-nova')).toBe(false);
  });

  it('mantém o serviço e descarta só a fonte que não conhece', () => {
    const parsed = statusSnapshotSchema.parse({
      environment: 'production',
      generatedAt: '2026-06-29T12:00:00Z',
      services: [service({ source: 'fonte-nova' }), service({ id: 'NFe:RS', source: 'svrs' })],
    });

    expect(parsed.services).toHaveLength(2);
    expect(parsed.services[0]?.source).toBeUndefined();
    expect(parsed.services[1]?.source).toBe('svrs');
  });

  it('continua recusando fonte que não é texto', () => {
    expect(() =>
      statusSnapshotSchema.parse({
        environment: 'production',
        generatedAt: '2026-06-29T12:00:00Z',
        services: [service({ source: 7 })],
      })
    ).toThrow();
  });

  it('lê o ponto de histórico e o evento com fonte nova', () => {
    const point = {
      timestamp: '2026-06-29T12:00:00Z',
      state: 'OPERATIONAL',
      cStat: 107,
      latencyMs: 0,
    };

    expect(historyPointSchema.parse({ ...point, source: 'fonte-nova' }).source).toBeUndefined();
    expect(
      notificationEventSchema.parse({
        type: 'SOURCE_DEGRADED',
        source: 'fonte-nova',
        occurredAt: '2026-06-29T12:00:00Z',
      }).source
    ).toBeUndefined();
  });

  it('tira do resumo só a saúde da fonte que não conhece', () => {
    const parsed = summarySchema.parse(summary([health('svrs'), health('fonte-nova')]));

    expect(parsed.sources?.map((s) => s.source)).toEqual(['svrs']);
  });

  it('continua recusando a saúde de fonte fora do formato', () => {
    expect(() =>
      summarySchema.parse(summary([{ ...health('svrs'), collected: 'muitos' }]))
    ).toThrow();
  });

  it('publica no JSON Schema de saída só as fontes do contrato', () => {
    const json = z.toJSONSchema(summarySchema, {
      target: 'draft-2020-12',
      io: 'output',
    }) as unknown as {
      properties: { sources: { items: { properties: { source: { enum: string[] } } } } };
    };

    expect(json.properties.sources.items.properties.source.enum).toEqual([
      'integranotas',
      'availability',
      'svrs',
      'sefapr',
      'sefazms',
    ]);
  });
});
