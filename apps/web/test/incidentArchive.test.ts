import { describe, expect, it } from 'vitest';
import type { IncidentArchiveDTO } from '@monitor-sefaz/contracts';
import { incidentsFromArchive, incidentStatsByUf } from '../src/lib/incidents.js';
import { filterIncidents, summarizeIncidents } from '../src/lib/incidentArchive.js';

const at = (iso: string) => Date.parse(iso);

const archive: IncidentArchiveDTO = {
  v: 1,
  since: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-15T15:00:00.000Z',
  runs: [
    // Uma queda do SVRS em duas UFs, ao mesmo tempo: vira uma ocorrência.
    {
      id: 'NFe:RS',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-10T12:00:00.000Z',
      end: '2026-12-10T12:30:00.000Z',
    },
    {
      id: 'NFe:SC',
      authorizer: 'SVRS',
      state: 'SLOWDOWN',
      start: '2026-12-10T12:05:00.000Z',
      end: '2026-12-10T12:30:00.000Z',
    },
    {
      id: 'CTe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: '2026-12-14T10:00:00.000Z',
      end: '2026-12-14T11:30:00.000Z',
    },
    {
      id: 'NFe:SP',
      authorizer: 'SP',
      state: 'SLOWDOWN',
      start: '2026-12-15T14:50:00.000Z',
      end: null,
    },
    // Começou em novembro (horário de Brasília): não entra nas quedas de dezembro.
    {
      id: 'MDFe:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: '2026-12-01T01:00:00.000Z',
      end: '2026-12-01T01:20:00.000Z',
    },
  ],
};

describe('incidentsFromArchive', () => {
  it('junta as UFs do mesmo autorizador que caíram juntas, mais recentes primeiro', () => {
    const incidents = incidentsFromArchive(archive);
    expect(incidents.map((i) => `${i.document}:${i.authorizer}`)).toEqual([
      'NFe:SP',
      'CTe:MT',
      'NFe:SVRS',
      'MDFe:MT',
    ]);
    const svrs = incidents.find((i) => i.authorizer === 'SVRS')!;
    expect(svrs.ufs).toEqual(['RS', 'SC']);
    expect(svrs.state).toBe('DOWN');
  });
});

describe('filterIncidents e summarizeIncidents', () => {
  const incidents = incidentsFromArchive(archive);
  const now = at(archive.updatedAt);

  it('filtra por UF mostrando só ela, e por janela', () => {
    const sc = filterIncidents(incidents, { uf: 'SC', since: 0 });
    expect(sc).toHaveLength(1);
    expect(sc[0]?.ufs).toEqual(['SC']);
    const lastDays = filterIncidents(incidents, { since: now - 2 * 86_400_000 });
    expect(lastDays.map((i) => i.document)).toEqual(['NFe', 'CTe']);
  });

  it('resume a média de volta, a mais longa e as em andamento', () => {
    const summary = summarizeIncidents(filterIncidents(incidents, { since: 0 }), now);
    expect(summary.count).toBe(4);
    expect(summary.ongoing).toBe(1);
    // (30 + 90 + 20) / 3 minutos
    expect(summary.meanRecoveryMs).toBeCloseTo((140 / 3) * 60_000);
    expect(summary.longestMs).toBe(90 * 60_000);
  });
});

describe('incidentStatsByUf', () => {
  it('conta as quedas que começaram no mês, por UF, e a média de volta', () => {
    const stats = incidentStatsByUf(incidentsFromArchive(archive), '2026-12', [
      'NFe',
      'CTe',
      'MDFe',
    ]);
    expect(stats.get('RS')).toEqual({ count: 1, meanRecoveryMs: 30 * 60_000 });
    expect(stats.get('SC')).toEqual({ count: 1, meanRecoveryMs: 30 * 60_000 });
    expect(stats.get('MT')).toEqual({ count: 1, meanRecoveryMs: 90 * 60_000 });
    expect(stats.get('SP')).toEqual({ count: 1, meanRecoveryMs: null });
    const nov = incidentStatsByUf(incidentsFromArchive(archive), '2026-11', ['MDFe']);
    expect(nov.get('MT')).toEqual({ count: 1, meanRecoveryMs: 20 * 60_000 });
  });
});
