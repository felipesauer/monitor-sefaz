import { describe, expect, it } from 'vitest';
import {
  emptyIncidentArchive,
  monthlyReportsFileSchema,
  recordIncidentRound,
  type IncidentArchiveDTO,
  type UptimeDailyDTO,
} from '@monitor-sefaz/contracts';
import {
  buildMonthlyReport,
  emptyMonthlyReports,
  LONGEST_INCIDENTS,
  monthIncidents,
  nfseMonth,
  updateMonthlyReports,
} from '../src/monthlyReports.js';
import type { NfseDailyFile } from '../src/nfseDaily.js';

const daily: UptimeDailyDTO = {
  v: 1,
  updatedAt: '2026-12-01T12:00:00.000Z',
  days: {
    '2026-11-11': { 'NFE:SP': [288, 288], 'NFE:MT': [280, 288], 'CTE:MT': [288, 288] },
    '2026-11-30': { 'NFE:SP': [287, 288], 'NFE:MT': [288, 288], 'CTE:MT': [0, 0] },
    '2026-12-01': { 'NFE:SP': [10, 10] },
  },
};

const archive: IncidentArchiveDTO = {
  v: 1,
  since: '2026-11-11T10:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
  runs: [
    // SVRS fora no RS e no SC ao mesmo tempo: uma ocorrência só.
    {
      id: 'NFE:RS',
      authorizer: 'SVRS',
      state: 'SLOWDOWN',
      start: '2026-11-20T12:00:00.000Z',
      end: '2026-11-20T12:30:00.000Z',
    },
    {
      id: 'NFE:SC',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-11-20T12:05:00.000Z',
      end: '2026-11-20T13:00:00.000Z',
    },
    // MT fora 2 h.
    {
      id: 'NFE:MT',
      authorizer: 'MT',
      state: 'DOWN',
      start: '2026-11-11T14:00:00.000Z',
      end: '2026-11-11T16:00:00.000Z',
    },
    // Começa às 23h50 de 30/11 em Brasília (02:50 UTC de 01/12): é de novembro.
    {
      id: 'NFE:SP',
      authorizer: 'SP',
      state: 'DOWN',
      start: '2026-12-01T02:50:00.000Z',
      end: null,
    },
    // Dezembro e "sem dados" ficam de fora.
    {
      id: 'NFE:SP',
      authorizer: 'SP',
      state: 'DOWN',
      start: '2026-12-01T10:00:00.000Z',
      end: '2026-12-01T10:10:00.000Z',
    },
    {
      id: 'CTE:MT',
      authorizer: 'MT',
      state: 'ERROR',
      start: '2026-11-12T10:00:00.000Z',
      end: '2026-11-12T20:00:00.000Z',
    },
  ],
};

describe('monthIncidents', () => {
  it('junta o mesmo autorizador e usa o mês de Brasília', () => {
    const incidents = monthIncidents(archive, '2026-11');
    expect(incidents).toHaveLength(3);
    const svrs = incidents.find((i) => i.authorizer === 'SVRS')!;
    expect(svrs).toMatchObject({ ufs: ['RS', 'SC'], state: 'DOWN' });
    expect(svrs.end).toBe(Date.parse('2026-11-20T13:00:00.000Z'));
    expect(incidents.some((i) => i.authorizer === 'SP' && i.end === null)).toBe(true);
  });

  it('o serviço que cai e some da fonte não engole as quedas seguintes do autorizador', () => {
    const HOUR = 3_600_000;
    const from = Date.parse('2026-12-03T12:00:00.000Z');
    const piDown = new Set(['2026-12-08T12', '2026-12-15T12', '2026-12-22T12']);
    let recorded = emptyIncidentArchive();
    for (let t = from; t < from + 27 * 24 * HOUR; t += HOUR) {
      const at = new Date(t).toISOString();
      const down = piDown.has(at.slice(0, 13));
      recorded = recordIncidentRound(
        recorded,
        [
          { id: 'NFe:PI', authorizer: 'SVRS', state: down ? 'DOWN' : 'OPERATIONAL' },
          // O AC é lido uma vez, fora do ar, e some.
          ...(t === from ? [{ id: 'NFe:AC', authorizer: 'SVRS', state: 'DOWN' as const }] : []),
        ],
        at
      );
    }
    expect(monthIncidents(recorded, '2026-12').map((i) => [i.ufs, i.end !== null])).toEqual([
      [['AC'], true],
      [['PI'], true],
      [['PI'], true],
      [['PI'], true],
    ]);
  });
});

describe('buildMonthlyReport', () => {
  const report = buildMonthlyReport(daily, archive, '2026-11', '2026-12-01T12:00:00.000Z')!;

  it('soma as leituras do mês por UF e por documento', () => {
    expect(report).toMatchObject({
      month: '2026-11',
      firstDay: '2026-11-11',
      lastDay: '2026-11-30',
      days: 2,
      uptime: [288 + 280 + 288 + 287 + 288, 288 * 5],
      documents: { CTE: [288, 288], NFE: [288 + 280 + 287 + 288, 288 * 4] },
      incidentCount: 3,
      incidentsSince: '2026-11-11T10:00:00.000Z',
    });
    expect(monthlyReportsFileSchema.parse({ v: 1, months: [report] }).months[0]).toEqual(report);
  });

  it('ordena as UFs da mais disponível para a menos', () => {
    expect(report.ufs.map((u) => u.uf)).toEqual(['SP', 'MT']);
    expect(report.ufs[1]).toMatchObject({
      uf: 'MT',
      uptime: [280 + 288 + 288, 288 * 3],
      documents: { CTE: [288, 288], NFE: [568, 576] },
      incidents: 1,
    });
  });

  it('lista as mais longas primeiro, contando a aberta até o fim do mês', () => {
    expect(report.longestIncidents.map((i) => i.authorizer)).toEqual(['MT', 'SVRS', 'SP']);
    expect(report.longestIncidents.length).toBeLessThanOrEqual(LONGEST_INCIDENTS);
    expect(report.longestIncidents.at(-1)).toMatchObject({ end: null });
  });

  it('não grava mês sem leitura', () => {
    expect(buildMonthlyReport(daily, archive, '2026-10', '2026-12-01T12:00:00.000Z')).toBeNull();
  });

  it('não marca início das ocorrências quando o arquivo cobria o mês inteiro', () => {
    const full = { ...archive, since: '2026-10-01T00:00:00.000Z' };
    expect(
      buildMonthlyReport(daily, full, '2026-11', '2026-12-01T12:00:00.000Z')!.incidentsSince
    ).toBeNull();
  });
});

describe('updateMonthlyReports', () => {
  it('grava só os meses fechados e não recalcula os já gravados', () => {
    const first = updateMonthlyReports(
      emptyMonthlyReports(),
      daily,
      archive,
      '2026-12-01T12:00:00.000Z'
    );
    expect(first.added).toEqual(['2026-11']);
    expect(first.file.months.map((r) => r.month)).toEqual(['2026-11']);

    const changed: UptimeDailyDTO = {
      ...daily,
      days: { ...daily.days, '2026-11-15': { 'NFE:SP': [0, 288] } },
    };
    const again = updateMonthlyReports(first.file, changed, archive, '2026-12-02T12:00:00.000Z');
    expect(again.added).toEqual([]);
    expect(again.file).toBe(first.file);
  });

  it('o mês corrente fica de fora até virar, no horário de Brasília', () => {
    // 01/12 às 01h UTC ainda é 30/11 em Brasília.
    expect(
      updateMonthlyReports(emptyMonthlyReports(), daily, archive, '2026-12-01T01:00:00.000Z').added
    ).toEqual([]);
  });
});

describe('NFS-e Nacional no relatório', () => {
  const nfseDaily: NfseDailyFile = {
    v: 1,
    updatedAt: '2026-12-01T12:00:00.000Z',
    days: {
      '2026-11-29': { sefin: [280, 288, 1], adn: [288, 288, 0] },
      '2026-11-30': { sefin: [288, 288, 1] },
      '2026-12-01': { sefin: [10, 10, 0] },
    },
  };

  it('soma as leituras e as quedas de cada API no mês', () => {
    expect(nfseMonth(nfseDaily, '2026-11')).toEqual([
      { id: 'sefin', name: 'Sefin Nacional', uptime: [568, 576], incidents: 2, days: 2 },
      {
        id: 'adn',
        name: 'ADN (Ambiente de Dados Nacional)',
        uptime: [288, 288],
        incidents: 0,
        days: 1,
      },
    ]);
    expect(nfseMonth(nfseDaily, '2026-10')).toBeUndefined();
    expect(nfseMonth(undefined, '2026-11')).toBeUndefined();
  });

  it('entra no relatório do mês, e fica de fora sem o arquivo', () => {
    const report = buildMonthlyReport(
      daily,
      archive,
      '2026-11',
      '2026-12-01T12:00:00.000Z',
      nfseDaily
    );
    expect(report?.nfse?.map((r) => r.id)).toEqual(['sefin', 'adn']);
    expect(() => monthlyReportsFileSchema.parse({ v: 1, months: [report] })).not.toThrow();
    const without = buildMonthlyReport(daily, archive, '2026-11', '2026-12-01T12:00:00.000Z');
    expect(without).not.toHaveProperty('nfse');
    const { file } = updateMonthlyReports(
      emptyMonthlyReports(),
      daily,
      archive,
      '2026-12-01T12:00:00.000Z',
      nfseDaily
    );
    expect(file.months[0]!.nfse?.[0]!.incidents).toBe(2);
  });
});
