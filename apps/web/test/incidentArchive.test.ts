import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import type { IncidentArchiveDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { incidentsFromArchive, incidentStatsByUf } from '../src/lib/incidents.js';
import {
  archiveCoversMonth,
  archiveWithLiveStatus,
  filterIncidents,
  incidentPeriod,
  incidentsCsv,
  summarizeIncidents,
} from '../src/lib/incidentArchive.js';
import { findIncident, incidentId } from '../src/lib/incidentRecord.js';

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

/** O arquivo como a coleta o deixa: o `since` nunca é mais velho que 90 dias. */
const recordedFrom = (start: string, updatedAt: string): IncidentArchiveDTO => ({
  v: 1,
  since: new Date(
    Math.max(Date.parse(start), Date.parse(updatedAt) - 90 * 86_400_000)
  ).toISOString(),
  updatedAt,
  runs: [],
});
const START = '2026-12-14T10:00:00.000Z';

describe('incidentPeriod', () => {
  it.each([
    ['2027-01-05T12:00:00.000Z', 'desde 14/12'],
    ['2027-03-14T09:59:00.000Z', 'desde 14/12'],
    ['2027-03-14T10:00:00.000Z', 'em 90 dias'],
    ['2027-06-01T12:00:00.000Z', 'em 90 dias'],
  ])('em %s, o arquivo começado em 14/12 cobre "%s"', (updatedAt, expected) => {
    expect(incidentPeriod(recordedFrom(START, updatedAt))).toBe(expected);
  });

  it('sem o arquivo, ou com o vazio da data zero, não inventa um começo', () => {
    const zero = new Date(0).toISOString();
    expect(incidentPeriod(undefined)).toBe('em 90 dias');
    expect(incidentPeriod({ v: 1, since: zero, updatedAt: zero, runs: [] })).toBe('em 90 dias');
  });
});

describe('archiveCoversMonth', () => {
  it.each([
    // O mês em que o registro começou conta, enquanto nada dele saiu do arquivo.
    ['2026-12', '2026-12-20T12:00:00.000Z', true],
    ['2026-12', '2027-03-14T09:59:00.000Z', true],
    ['2026-12', '2027-03-14T10:00:00.000Z', false],
    ['2026-11', '2026-12-20T12:00:00.000Z', false],
    // Janeiro começa às 3h UTC: inteiro até 90 dias depois disso.
    ['2027-01', '2027-04-01T03:00:00.000Z', true],
    ['2027-01', '2027-04-01T03:05:00.000Z', false],
    ['2027-03', '2027-04-01T03:05:00.000Z', true],
  ])('%s, com o arquivo de %s: %s', (month, updatedAt, expected) => {
    expect(archiveCoversMonth(recordedFrom(START, updatedAt), month)).toBe(expected);
  });

  it('sem o arquivo não cobre mês nenhum', () => {
    expect(archiveCoversMonth(undefined, '2026-12')).toBe(false);
  });
});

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

  it('filtra por janela', () => {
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
    const stats = incidentStatsByUf(archive, '2026-12', ['NFe', 'CTe', 'MDFe']);
    expect(stats.get('RS')).toEqual({ count: 1, meanRecoveryMs: 30 * 60_000 });
    // SC caiu 5 minutos depois do RS, na mesma queda do SVRS.
    expect(stats.get('SC')).toEqual({ count: 1, meanRecoveryMs: 25 * 60_000 });
    expect(stats.get('MT')).toEqual({ count: 1, meanRecoveryMs: 90 * 60_000 });
    expect(stats.get('SP')).toEqual({ count: 1, meanRecoveryMs: null });
    const nov = incidentStatsByUf(archive, '2026-11', ['MDFe']);
    expect(nov.get('MT')).toEqual({ count: 1, meanRecoveryMs: 20 * 60_000 });
  });
});

describe('ocorrências de um estado só', () => {
  // O AC ficou instável por 15 minutos e voltou; o AL, do mesmo SVRS, caiu e segue fora.
  const mixed: IncidentArchiveDTO = {
    ...archive,
    runs: [
      {
        id: 'NFe:AL',
        authorizer: 'SVRS',
        state: 'DOWN',
        start: '2026-12-15T05:00:00.000Z',
        end: null,
      },
      {
        id: 'NFe:AC',
        authorizer: 'SVRS',
        state: 'SLOWDOWN',
        start: '2026-12-15T05:10:00.000Z',
        end: '2026-12-15T05:25:00.000Z',
      },
    ],
  };
  const now = at(archive.updatedAt);

  it('têm o início, o fim e a gravidade do estado, e não os do conjunto', () => {
    const [ac, ...rest] = incidentsFromArchive(mixed, 0, 'AC');
    expect(rest).toEqual([]);
    expect(ac).toMatchObject({
      ufs: ['AC'],
      state: 'SLOWDOWN',
      start: at('2026-12-15T05:10:00.000Z'),
      end: at('2026-12-15T05:25:00.000Z'),
    });
    expect(incidentsFromArchive(mixed, 0, 'AL')[0]).toMatchObject({ state: 'DOWN', end: null });
    expect(incidentsFromArchive(mixed, 0, 'SP')).toEqual([]);
  });

  it('a planilha do estado leva os 15 minutos dele', () => {
    const row = incidentsCsv(incidentsFromArchive(mixed, 0, 'AC'), now)
      .trim()
      .split('\n')
      .at(-1);
    expect(row).toContain(';15;NFe;SVRS;instável;AC');
  });

  it('o link abre o registro da ocorrência inteira', () => {
    const [ac] = incidentsFromArchive(mixed, 0, 'AC');
    const whole = incidentsFromArchive(mixed);
    expect(findIncident(whole, incidentId(ac!))?.ufs).toEqual(['AC', 'AL']);
    // Quem começou a ocorrência tem o mesmo endereço sem precisar de outro início.
    expect(incidentsFromArchive(mixed, 0, 'AL')[0]?.recordStart).toBeUndefined();
  });

  it('duas quedas do estado dentro de uma só do SVRS aparecem separadas', () => {
    const twice: IncidentArchiveDTO = {
      ...mixed,
      runs: [
        ...mixed.runs,
        {
          id: 'NFe:AC',
          authorizer: 'SVRS',
          state: 'DOWN',
          start: '2026-12-15T09:00:00.000Z',
          end: '2026-12-15T09:10:00.000Z',
        },
      ],
    };
    const ids = incidentsFromArchive(twice, 0, 'AC').map(incidentId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(incidentsFromArchive(twice)).toHaveLength(1);
  });
});

describe('ocorrência que terminou por falta de leitura', () => {
  const START = '2026-12-10T15:00:00.000Z';
  const LAST = '2026-12-10T15:20:00.000Z';
  const run = (
    uf: string,
    end: string | null,
    unread = false
  ): IncidentArchiveDTO['runs'][number] => ({
    id: `NFe:${uf}`,
    authorizer: 'SVRS',
    state: 'DOWN',
    start: START,
    end,
    ...(unread ? { lastReadAt: end ?? LAST } : {}),
  });
  const merge = (...runs: IncidentArchiveDTO['runs']) => {
    const incidents = incidentsFromArchive({ ...archive, runs });
    expect(incidents).toHaveLength(1);
    return incidents[0]!;
  };

  it('leva a última leitura até a ocorrência', () => {
    expect(merge(run('AC', LAST, true))).toMatchObject({ end: at(LAST), lastReadAt: at(LAST) });
  });

  it('sem leitura há menos de 24 horas, continua só em andamento', () => {
    const incident = merge(run('AC', null, true));
    expect(incident.end).toBeNull();
    expect(incident.lastReadAt).toBeUndefined();
  });

  it.each([
    ['voltou depois', '2026-12-10T15:40:00.000Z'],
    ['voltou nessa mesma leitura', LAST],
    ['ainda está fora', null],
  ])('outro estado que %s decide o fim, em qualquer ordem', (_, end) => {
    for (const runs of [
      [run('AC', LAST, true), run('AL', end)],
      [run('AL', end), run('AC', LAST, true)],
    ]) {
      const incident = merge(...runs);
      expect(incident.end).toBe(end === null ? null : at(end));
      expect(incident.lastReadAt).toBeUndefined();
    }
  });

  it('a volta de outro estado antes da última leitura não vale para a ocorrência', () => {
    const early = run('AL', '2026-12-10T15:10:00.000Z');
    for (const runs of [
      [run('AC', LAST, true), early],
      [early, run('AC', LAST, true)],
    ]) {
      expect(merge(...runs)).toMatchObject({ end: at(LAST), lastReadAt: at(LAST) });
    }
    // Na lista de cada estado, vale o que se leu dele.
    const own = (uf: string) =>
      incidentsFromArchive({ ...archive, runs: [run('AC', LAST, true), early] }, 0, uf)[0]!;
    expect(own('AC').lastReadAt).toBe(at(LAST));
    expect(own('AL').lastReadAt).toBeUndefined();
  });
});

describe('archiveWithLiveStatus', () => {
  const baseTime = at('2026-12-15T15:00:00.000Z');
  const iso = (offsetMin: number) => new Date(baseTime + offsetMin * 60_000).toISOString();
  const makeStatus = (
    offsetMin: number,
    state: 'OPERATIONAL' | 'DOWN' | 'SLOWDOWN'
  ): StatusSnapshotDTO => ({
    environment: 'production',
    generatedAt: iso(offsetMin),
    services: [
      {
        id: 'NFe:MT',
        document: DocumentType.NFe,
        uf: 'MT',
        authorizer: 'MT',
        environment: 'production',
        state,
        cStat: state === 'OPERATIONAL' ? 107 : null,
        xMotivo: null,
        latencyMs: 120,
        error: null,
        checkedAt: iso(offsetMin),
      },
    ],
  });

  it('devolve undefined sem arquivo gravado e mantém o arquivo sem status', () => {
    const empty: IncidentArchiveDTO = {
      v: 1,
      since: '1970-01-01T00:00:00.000Z',
      updatedAt: iso(0),
      runs: [],
    };
    expect(archiveWithLiveStatus(undefined, makeStatus(5, 'DOWN'))).toBeUndefined();
    expect(archiveWithLiveStatus(empty, makeStatus(5, 'DOWN'))).toBeUndefined();
    expect(archiveWithLiveStatus(archive, undefined)).toBe(archive);
  });

  it('soma o status mais novo quando o arquivo não está parado', () => {
    const merged = archiveWithLiveStatus(archive, makeStatus(5, 'DOWN'));
    expect(merged?.updatedAt).toBe(iso(5));
    expect(
      incidentsFromArchive(merged!).find((i) => i.authorizer === 'MT' && i.end === null)
    ).toMatchObject({ document: 'NFe', ufs: ['MT'], state: 'DOWN', start: at(iso(5)) });
  });

  it('mantém o arquivo quando o status não é mais novo ou o arquivo já passou de 30 min', () => {
    expect(archiveWithLiveStatus(archive, makeStatus(0, 'DOWN'))).toBe(archive);
    expect(archiveWithLiveStatus(archive, makeStatus(-5, 'DOWN'))).toBe(archive);
    expect(archiveWithLiveStatus(archive, makeStatus(30, 'DOWN'))).toBe(archive);
  });
});
