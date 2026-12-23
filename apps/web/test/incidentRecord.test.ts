import { describe, expect, it } from 'vitest';
import {
  emptyIncidentArchive,
  pruneIncidentArchive,
  recordIncidentRound,
  type IncidentArchiveDTO,
  type ServiceStateValue,
} from '@monitor-sefaz/contracts';
import {
  findIncident,
  incidentHref,
  incidentId,
  incidentParts,
  startsAtArchiveEdge,
} from '../src/lib/incidentRecord.js';
import { incidentsFromArchive } from '../src/lib/incidents.js';

const T0 = Date.parse('2026-12-15T16:05:12.345Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

/** Soma rodadas ao arquivo, como a coleta: cada uma dá o estado do CT-e por UF. */
function collect(
  rounds: readonly [min: number, states: Record<string, ServiceStateValue>][],
  from: IncidentArchiveDTO = emptyIncidentArchive()
): IncidentArchiveDTO {
  return rounds.reduce(
    (archive, [min, states]) =>
      recordIncidentRound(
        archive,
        Object.entries(states).map(([uf, state]) => ({
          id: `CTe:${uf}`,
          authorizer: 'SVRS',
          state,
        })),
        at(min)
      ),
    from
  );
}

const only = (archive: IncidentArchiveDTO) => {
  const incidents = incidentsFromArchive(archive);
  expect(incidents).toHaveLength(1);
  return incidents[0]!;
};

describe('incidentId', () => {
  it('leva documento, autorizador e início em UTC, e o link os põe no #', () => {
    const incident = { document: 'CTe', authorizer: 'SVRS', start: T0 };
    expect(incidentId(incident)).toBe('CTe-SVRS-20261215T1605Z');
    expect(incidentHref(incident)).toBe('/ocorrencia/#CTe-SVRS-20261215T1605Z');
  });

  it('continua o mesmo quando a ocorrência piora, ganha estados, fecha e envelhece', () => {
    const opened = collect([
      [-5, { AC: 'OPERATIONAL', AL: 'OPERATIONAL' }],
      [0, { AC: 'SLOWDOWN', AL: 'OPERATIONAL' }],
    ]);
    const id = incidentId(only(opened));
    const worse = collect([[5, { AC: 'DOWN', AL: 'DOWN' }]], opened);
    const partial = collect([[10, { AC: 'OPERATIONAL', AL: 'DOWN' }]], worse);
    const closed = collect([[40, { AC: 'OPERATIONAL', AL: 'OPERATIONAL' }]], partial);
    const old = pruneIncidentArchive(closed, at(89 * 24 * 60));
    for (const archive of [worse, partial, closed, old]) {
      expect(findIncident(incidentsFromArchive(archive), id)).toBeDefined();
      expect(incidentId(only(archive))).toBe(id);
    }
    const gone = pruneIncidentArchive(closed, at(91 * 24 * 60));
    expect(findIncident(incidentsFromArchive(gone), id)).toBeUndefined();
  });

  it('separa duas quedas do mesmo serviço no mesmo dia', () => {
    const archive = collect([
      [0, { AC: 'DOWN' }],
      [5, { AC: 'OPERATIONAL' }],
      [25, { AC: 'DOWN' }],
      [30, { AC: 'OPERATIONAL' }],
    ]);
    const incidents = incidentsFromArchive(archive);
    expect(new Set(incidents.map(incidentId)).size).toBe(2);
    for (const i of incidents) expect(findIncident(incidents, incidentId(i))).toBe(i);
  });

  it('não acha nada com um identificador vazio, estragado ou de outra ocorrência', () => {
    const incidents = incidentsFromArchive(collect([[0, { AC: 'DOWN' }]]));
    for (const id of ['', 'x', '%E0%A4%A', 'CTe-SVRS-20261215T1606Z', 'NFe-SVRS-20261215T1605Z'])
      expect(findIncident(incidents, id)).toBeUndefined();
  });
});

describe('incidentParts', () => {
  it('dá o horário de cada estado e deixa de fora as outras ocorrências', () => {
    const archive = collect([
      [0, { AC: 'DOWN', AL: 'OPERATIONAL' }],
      [5, { AC: 'OPERATIONAL', AL: 'SLOWDOWN' }],
      [15, { AC: 'DOWN', AL: 'SLOWDOWN' }],
      [20, { AC: 'OPERATIONAL', AL: 'OPERATIONAL' }],
      [120, { AC: 'DOWN', AL: 'OPERATIONAL' }],
    ]);
    archive.runs.push({ id: 'NFe:AC', authorizer: 'SVRS', state: 'DOWN', start: at(0), end: null });
    archive.runs.push({ id: 'CTe:SP', authorizer: 'SP', state: 'DOWN', start: at(0), end: null });
    const incident = incidentsFromArchive(archive).find(
      (i) => i.document === 'CTe' && i.authorizer === 'SVRS' && i.start === T0
    )!;
    const min = (ms: number | null) => (ms === null ? null : (ms - T0) / 60_000);
    expect(
      incidentParts(archive, incident).map((p) => [p.uf, p.state, min(p.start), min(p.end)])
    ).toEqual([
      ['AC', 'DOWN', 0, 5],
      ['AC', 'DOWN', 15, 20],
      ['AL', 'SLOWDOWN', 5, 20],
    ]);
  });
});

describe('startsAtArchiveEdge', () => {
  it('avisa só da ocorrência que já vinha de antes do registro', () => {
    const first = collect([[0, { AC: 'DOWN' }]]);
    expect(startsAtArchiveEdge(first, only(first))).toBe(true);
    const later = collect([
      [0, { AC: 'OPERATIONAL' }],
      [60, { AC: 'DOWN' }],
    ]);
    expect(startsAtArchiveEdge(later, only(later))).toBe(false);
  });
});
