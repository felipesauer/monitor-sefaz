import type { DataSource, IncidentArchive, NewsFile, StatusSnapshot } from '../src/index.js';

/** Domingo, 20/12/2026, 08:00 em Brasília (dentro da janela do SVRS). */
export const SUNDAY_8AM = Date.parse('2026-12-20T11:00:00.000Z');
/** Quarta, 16/12/2026, 13:00 em Brasília. */
export const WEDNESDAY_1PM = Date.parse('2026-12-16T16:00:00.000Z');

export const STATUS: StatusSnapshot = {
  generatedAt: '2026-12-16T15:58:00.000Z',
  services: [
    {
      id: 'CTe:MT',
      document: 'CTe',
      uf: 'MT',
      authorizer: 'MT',
      state: 'DOWN',
      cStat: 108,
      xMotivo: 'Serviço paralisado momentaneamente',
    },
    {
      id: 'NFe:MT',
      document: 'NFe',
      uf: 'MT',
      authorizer: 'MT',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
    {
      id: 'MDFe:MT',
      document: 'MDFe',
      uf: 'MT',
      authorizer: 'SVRS',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
    {
      id: 'NFe:AC',
      document: 'NFe',
      uf: 'AC',
      authorizer: 'SVRS',
      state: 'CONTINGENCY',
      cStat: null,
      xMotivo: null,
    },
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
  ],
};

export const INCIDENTS: IncidentArchive = {
  since: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-12-16T15:58:00.000Z',
  runs: [
    // Queda do SVRS que pegou duas UFs juntas.
    {
      id: 'NFe:AC',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-15T13:05:00.000Z',
      end: '2026-12-15T13:40:00.000Z',
    },
    {
      id: 'NFe:AL',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-15T13:05:00.000Z',
      end: '2026-12-15T13:40:00.000Z',
    },
    { id: 'CTe:MT', authorizer: 'MT', state: 'DOWN', start: '2026-12-16T15:00:00.000Z', end: null },
    // Antiga: fora da janela de 7 dias.
    {
      id: 'NFe:SP',
      authorizer: 'SP',
      state: 'SLOWDOWN',
      start: '2026-11-01T10:00:00.000Z',
      end: '2026-11-01T11:00:00.000Z',
    },
  ],
};

export const NEWS: NewsFile = {
  updatedAt: '2026-12-16T15:00:00.000Z',
  items: [
    {
      title: 'Nota Técnica 2026.002',
      link: 'https://example.org/nt-2026-002',
      source: 'Portal da NF-e',
      category: 'technical-note',
      documents: ['NFe', 'NFCe'],
      publishedAt: '2026-12-10',
      firstSeenAt: '2026-12-10T12:00:00.000Z',
    },
    {
      title: 'Informe sobre o CT-e',
      link: null,
      source: 'Portal do CT-e',
      category: 'technical-report',
      documents: ['CTe'],
      publishedAt: null,
      firstSeenAt: '2026-12-08T12:00:00.000Z',
    },
  ],
};

export function fakeData(overrides: Partial<DataSource> = {}): DataSource {
  return {
    siteUrl: 'https://monitor.example/',
    status: async () => STATUS,
    incidents: async () => INCIDENTS,
    news: async () => NEWS,
    ...overrides,
  };
}
