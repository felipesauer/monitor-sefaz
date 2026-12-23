import { describe, it, expect } from 'vitest';
import { ALL_UFS, DocumentType, type UF } from '@monitor-sefaz/catalog';
import type {
  DetailSnapshotDTO,
  HistoryPointDTO,
  ServiceStateValue,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import {
  CONTINGENCY_MODES,
  cellKey,
  contingencyModes,
  contingencySince,
  earliestStart,
  lastContingencyStart,
  nfeSvcUfs,
  serviceMatrix,
  servicesInContingency,
  svcState,
  svcUfs,
} from '../src/lib/contingency.js';
import { DOCUMENTS } from '../src/lib/ufFacts.js';

const service = (
  document: string,
  uf: string,
  state: ServiceStateValue,
  authorizer = 'SVRS'
): ServiceStatusDTO =>
  ({
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 0,
    error: null,
    checkedAt: '2026-12-12T12:00:00.000Z',
  }) as ServiceStatusDTO;

const point = (timestamp: string, state: ServiceStateValue): HistoryPointDTO => ({
  timestamp,
  state,
  cStat: null,
  latencyMs: 0,
});

describe('servicesInContingency', () => {
  it('fica só com quem está em contingência, na ordem dos documentos e por UF', () => {
    const result = servicesInContingency([
      service('CTe', 'SP', 'CONTINGENCY'),
      service('NFe', 'SP', 'CONTINGENCY'),
      service('NFe', 'BA', 'CONTINGENCY'),
      service('NFe', 'MG', 'DOWN'),
    ]);
    expect(result.map((s) => s.id)).toEqual(['NFe:BA', 'NFe:SP', 'CTe:SP']);
  });
});

describe('serviceMatrix', () => {
  it('indexa cada serviço por documento e UF', () => {
    const matrix = serviceMatrix([service('NFe', 'SP', 'OPERATIONAL')]);
    expect(matrix.get(cellKey('NFe', 'SP'))?.state).toBe('OPERATIONAL');
    expect(matrix.get(cellKey('NFe', 'RJ'))).toBeUndefined();
  });
});

describe('contingencySince', () => {
  it('devolve o início da sequência de contingência que chega até agora', () => {
    const points = [
      point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
      point('2026-12-12T10:05:00Z', 'OPERATIONAL'),
      point('2026-12-12T10:15:00Z', 'CONTINGENCY'),
      point('2026-12-12T10:10:00Z', 'CONTINGENCY'),
    ];
    expect(contingencySince(points)).toEqual({ since: '2026-12-12T10:10:00Z', atEdge: false });
  });

  it('não encerra a sequência numa leitura sem dados', () => {
    const points = [
      point('2026-12-12T09:00:00Z', 'OPERATIONAL'),
      point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
      point('2026-12-12T11:00:00Z', 'ERROR'),
      point('2026-12-12T12:00:00Z', 'CONTINGENCY'),
      point('2026-12-12T13:00:00Z', 'ERROR'),
    ];
    expect(contingencySince(points)).toEqual({ since: '2026-12-12T10:00:00Z', atEdge: false });
  });

  it('marca o começo que coincide com o do histórico, porque ela já vinha de antes', () => {
    const points = [
      point('2026-12-12T09:00:00Z', 'ERROR'),
      point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
      point('2026-12-12T11:00:00Z', 'CONTINGENCY'),
    ];
    expect(contingencySince(points)).toEqual({ since: '2026-12-12T10:00:00Z', atEdge: true });
  });

  it('entre os documentos do estado, vale o começo mais antigo', () => {
    const old = { since: '2026-12-12T10:00:00Z', atEdge: true };
    expect(earliestStart([{ since: '2026-12-13T10:00:00Z', atEdge: false }, null, old])).toBe(old);
    expect(earliestStart([null])).toBeNull();
  });

  it('é null quando a série não termina em contingência ou não existe', () => {
    expect(contingencySince(undefined)).toBeNull();
    expect(contingencySince([])).toBeNull();
    expect(
      contingencySince([
        point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
        point('2026-12-12T10:05:00Z', 'OPERATIONAL'),
      ])
    ).toBeNull();
  });
});

describe('nfeSvcUfs', () => {
  it('reparte as 27 UFs entre o SVC-AN e o SVC-RS, como o catalog', () => {
    const groups = nfeSvcUfs();
    expect(groups.map((g) => g.svc)).toEqual(['SVCAN', 'SVCRS']);
    expect(groups.flatMap((g) => g.ufs)).toHaveLength(27);
    expect(groups.find((g) => g.svc === 'SVCRS')?.ufs).toContain('BA');
    expect(groups.find((g) => g.svc === 'SVCAN')?.ufs).toContain('SP');
  });
});

describe('svcUfs', () => {
  it('reparte as 27 UFs entre o SVC-RS e o SVC-SP no CT-e', () => {
    const groups = svcUfs(DocumentType.CTe);
    expect(groups.map((g) => g.svc)).toEqual(['SVCRS', 'SVCSP']);
    expect(groups.flatMap((g) => g.ufs)).toHaveLength(27);
    expect(groups.find((g) => g.svc === 'SVCRS')?.ufs).toEqual([
      'AP',
      'MS',
      'MT',
      'PE',
      'RR',
      'SP',
    ]);
  });

  it('não tem SVC nos documentos de contingência off-line', () => {
    expect(svcUfs(DocumentType.NFCe)).toEqual([]);
    expect(svcUfs(DocumentType.MDFe)).toEqual([]);
  });
});

describe('svcState', () => {
  const details = (
    authorizers: Partial<DetailSnapshotDTO['authorizers'][number]>[]
  ): DetailSnapshotDTO => ({
    generatedAt: '2026-12-12T12:00:00.000Z',
    authorizers: authorizers.map((a) => ({
      document: DocumentType.NFe,
      authorizer: 'SVCAN',
      environment: 'production',
      source: 'availability',
      ufs: [],
      operations: [],
      ...a,
    })),
  });

  it('dá o pior estado das operações do SVC, na fonte de maior precedência', () => {
    const snapshot = details([
      {
        source: 'availability',
        operations: [{ operation: 'Autorização4', state: 'DOWN', cStat: null }],
      },
      {
        source: 'svrs',
        operations: [
          { operation: 'WS Autorizacao', state: 'OPERATIONAL', cStat: 107 },
          { operation: 'WS Consulta', state: 'SLOWDOWN', cStat: 107 },
        ],
      },
    ]);
    expect(svcState(snapshot, 'SVCAN')).toBe('SLOWDOWN');
  });

  it('é null sem leitura do SVC, ou só com homologação', () => {
    expect(svcState(undefined, 'SVCAN')).toBeNull();
    const homolog = details([
      {
        environment: 'homologation',
        operations: [{ operation: 'Autorização4', state: 'OPERATIONAL', cStat: null }],
      },
    ]);
    expect(svcState(homolog, 'SVCAN')).toBeNull();
    expect(svcState(homolog, 'SVCRS')).toBeNull();
  });

  it('lê o SVC do documento pedido, sem misturar NF-e e CT-e', () => {
    const snapshot = details([
      {
        document: DocumentType.CTe,
        authorizer: 'SVCRS',
        operations: [{ operation: 'Recepção', state: 'DOWN', cStat: null }],
      },
      {
        authorizer: 'SVCRS',
        operations: [{ operation: 'Autorização4', state: 'OPERATIONAL', cStat: null }],
      },
    ]);
    expect(svcState(snapshot, 'SVCRS', DocumentType.CTe)).toBe('DOWN');
    expect(svcState(snapshot, 'SVCRS')).toBe('OPERATIONAL');
  });
});

describe('CONTINGENCY_MODES do CT-e', () => {
  it('não diz mais que o SVC do CT-e não é mapeado', () => {
    expect(CONTINGENCY_MODES[DocumentType.CTe].note).toBeUndefined();
  });
});

describe('CONTINGENCY_MODES', () => {
  it('cobre os oito documentos, e quem não tem modalidade explica por quê', () => {
    for (const document of DOCUMENTS) {
      const entry = CONTINGENCY_MODES[document];
      expect(entry.modes.length > 0 || Boolean(entry.note), document).toBe(true);
    }
    expect(CONTINGENCY_MODES[DocumentType.NFCe].modes[0]?.tpEmis).toBe('9');
  });
});

describe('lastContingencyStart', () => {
  it('acha a entrada em contingência mais recente entre todos os serviços', () => {
    const series = {
      'NFE:SP': [
        point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
        point('2026-12-12T10:05:00Z', 'OPERATIONAL'),
      ],
      'NFE:BA': [
        point('2026-12-13T10:20:00Z', 'CONTINGENCY'),
        point('2026-12-13T10:10:00Z', 'CONTINGENCY'),
        point('2026-12-13T10:05:00Z', 'OPERATIONAL'),
        point('2026-12-13T10:25:00Z', 'OPERATIONAL'),
      ],
    };
    expect(lastContingencyStart(series)).toEqual({
      id: 'NFE:BA',
      since: '2026-12-13T10:10:00Z',
      atEdge: false,
    });
  });

  it('a que já vinha do começo do histórico não conta como entrada, só vale se for a única', () => {
    const ongoing = [
      point('2026-12-12T10:00:00Z', 'CONTINGENCY'),
      point('2026-12-14T10:00:00Z', 'CONTINGENCY'),
    ];
    const entered = [
      point('2026-12-11T10:00:00Z', 'OPERATIONAL'),
      point('2026-12-11T11:00:00Z', 'CONTINGENCY'),
      point('2026-12-11T12:00:00Z', 'ERROR'),
      point('2026-12-11T13:00:00Z', 'CONTINGENCY'),
    ];
    expect(lastContingencyStart({ 'NFe:PE': ongoing })).toEqual({
      id: 'NFe:PE',
      since: '2026-12-12T10:00:00Z',
      atEdge: true,
    });
    for (const series of [
      { 'NFe:PE': ongoing, 'NFe:SP': entered },
      { 'NFe:SP': entered, 'NFe:PE': ongoing },
    ]) {
      expect(lastContingencyStart(series)).toEqual({
        id: 'NFe:SP',
        since: '2026-12-11T11:00:00Z',
        atEdge: false,
      });
    }
  });

  it('é null sem série ou sem contingência no período', () => {
    expect(lastContingencyStart(undefined)).toBeNull();
    expect(
      lastContingencyStart({ 'NFE:SP': [point('2026-12-12T10:00:00Z', 'OPERATIONAL')] })
    ).toBeNull();
  });
});

describe('contingencyModes', () => {
  const names = (document: DocumentType, uf?: UF) =>
    contingencyModes(document, uf).map((m) => m.name);

  it('tira o EPEC da NF-e no PR e na PB, e só ali', () => {
    for (const uf of ALL_UFS) {
      const hasEpec = names(DocumentType.NFe, uf).includes('EPEC');
      expect(hasEpec, uf).toBe(uf !== 'PR' && uf !== 'PB');
      expect(names(DocumentType.NFe, uf), uf).toContain('FS-DA');
    }
  });

  it('sem estado escolhido, avisa onde o EPEC da NF-e não é aceito', () => {
    const epec = contingencyModes(DocumentType.NFe).find((m) => m.name === 'EPEC');
    expect(epec?.description).toContain('Não é aceito em: PB, PR.');
  });

  it('não mexe no EPEC do CT-e', () => {
    expect(names(DocumentType.CTe, 'PR')).toContain('EPEC');
    expect(contingencyModes(DocumentType.CTe)).toEqual(CONTINGENCY_MODES.CTe.modes);
  });
});
