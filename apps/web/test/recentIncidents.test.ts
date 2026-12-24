import { describe, expect, it } from 'vitest';
import type { DocumentType } from '@monitor-sefaz/catalog';
import {
  appendObservations,
  emptyCompactHistory,
  emptyIncidentArchive,
  expandAllSeries,
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  pruneCompactHistory,
  recordIncidentRound,
  type CompactHistoryDTO,
  type IncidentArchiveDTO,
  type ServiceStateValue,
  type ServiceStatusDTO,
  type StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import type { HistorySeries } from '../src/api/DataSource.js';
import { recentIncidents } from '../src/lib/recentIncidents.js';
import { computeTrends } from '../src/lib/trends.js';

const STEP = 5 * 60_000;
const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-20T00:00:00Z');
const NONE = emptyIncidentArchive();

const service = (id: string, state: ServiceStateValue, at: string): ServiceStatusDTO => {
  const [document, uf] = id.split(':') as [DocumentType, string];
  return {
    id,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 100,
    error: null,
    checkedAt: at,
  };
};

const snapshot = (at: number, states: Record<string, ServiceStateValue>): StatusSnapshotDTO => {
  const generatedAt = new Date(at).toISOString();
  return {
    environment: 'production',
    generatedAt,
    services: Object.entries(states).map(([id, state]) => service(id, state, generatedAt)),
  };
};

interface Round {
  at: number;
  status: StatusSnapshotDTO;
  archive: IncidentArchiveDTO;
  series: HistorySeries;
}

/** Coletas de 5 em 5 minutos do NFe:MT, fora do ar em `[downAt, upAt)`. */
function rounds(until: number, downAt: number, upAt: number): Round[] {
  let archive = NONE;
  let history: CompactHistoryDTO = emptyCompactHistory(new Date(T0).toISOString(), STEP);
  const out: Round[] = [];
  for (let at = T0; at <= until; at += STEP) {
    const status = snapshot(at, { 'NFe:MT': at >= downAt && at < upAt ? 'DOWN' : 'OPERATIONAL' });
    archive = recordIncidentRound(archive, status.services, status.generatedAt);
    history = pruneCompactHistory(
      appendObservations(history, status.services, at),
      PERIOD_MS['72h']
    );
    const series = expandAllSeries(history, { stepMs: LATENCY_BUCKET_MS, worstState: true });
    out.push({ at, status, archive, series });
  }
  return out;
}

describe('ocorrências recentes da home', () => {
  // Depois de a janela de 72 horas encher, que é o caso de todo dia.
  const downAt = T0 + 75 * HOUR + 10 * 60_000;
  const upAt = downAt + 10 * 60_000;
  const all = rounds(upAt + 72 * HOUR, downAt, upAt);

  it('uma queda de 10 minutos aparece com o horário certo em qualquer coleta das 72 horas', () => {
    const after = all.filter((r) => r.at >= upAt);
    expect(after).toHaveLength(72 * 12 + 1);
    for (const r of after) {
      const incidents = recentIncidents(r.archive, r.status, r.series);
      expect(incidents, r.status.generatedAt).toMatchObject([
        { document: 'NFe', authorizer: 'MT', state: 'DOWN', start: downAt, end: upAt },
      ]);
    }
  });

  it('o topo conta essa queda em toda coleta das 24 horas', () => {
    const day = all.filter((r) => r.at >= downAt && r.at <= downAt + 24 * HOUR);
    const missed = day.filter((r) => computeTrends(r.series, r.at).failed24h !== 1);
    expect(missed.map((r) => r.status.generatedAt)).toEqual([]);
  });

  it('sem o arquivo (self-host), a série mostra a queda, na precisão de uma hora', () => {
    for (const r of all.filter((x) => x.at >= upAt + HOUR && x.at < downAt + 71 * HOUR)) {
      const [incident, ...others] = recentIncidents(NONE, r.status, r.series)!;
      expect(others).toEqual([]);
      expect(incident, r.status.generatedAt).toMatchObject({ authorizer: 'MT', state: 'DOWN' });
      expect(Math.abs(incident!.start - downAt)).toBeLessThanOrEqual(HOUR);
      expect(Math.abs(incident!.end! - upAt)).toBeLessThanOrEqual(HOUR);
    }
  });
});

describe('arquivo de ocorrências atrás do status', () => {
  const NOW = T0 + 80 * HOUR;
  const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
  const archive = (
    updatedMinutesAgo: number,
    runs: IncidentArchiveDTO['runs'] = []
  ): IncidentArchiveDTO => ({ v: 1, since: iso(4000), updatedAt: iso(updatedMinutesAgo), runs });
  const open = {
    id: 'NFe:MT',
    authorizer: 'MT',
    state: 'DOWN' as const,
    start: iso(60),
    end: null,
  };

  it('soma a queda que o status ao vivo já traz e o arquivo ainda não', () => {
    const status = snapshot(NOW, { 'NFe:MT': 'DOWN' });
    expect(recentIncidents(archive(5), status, {})).toMatchObject([
      { authorizer: 'MT', start: NOW, end: null },
    ]);
  });

  it('fecha a queda que o status ao vivo já diz que voltou', () => {
    const status = snapshot(NOW, { 'NFe:MT': 'OPERATIONAL' });
    expect(recentIncidents(archive(5, [open]), status, {})).toMatchObject([
      { start: NOW - HOUR, end: NOW },
    ]);
  });

  it('parado há mais de meia hora, não responde pelas últimas horas: vale a série', () => {
    const status = snapshot(NOW, { 'NFe:MT': 'OPERATIONAL' });
    const point = (minutesAgo: number, state: ServiceStateValue) => ({
      timestamp: iso(minutesAgo),
      state,
      cStat: null,
      latencyMs: 100,
    });
    const series = { 'NFe:MT': [point(120, 'DOWN'), point(60, 'OPERATIONAL')] };
    expect(recentIncidents(archive(300), status, series)).toHaveLength(1);
    // Sem a série também, não há como dizer que nada caiu.
    expect(recentIncidents(archive(300), status, undefined)).toBeUndefined();
    expect(recentIncidents(NONE, status, undefined)).toBeUndefined();
  });

  it('não muda o começo quando um dos estados do autorizador voltou antes das 72 horas', () => {
    const run = (uf: string, start: number, end: number) => ({
      id: `NFe:${uf}`,
      authorizer: 'SVRS',
      state: 'DOWN' as const,
      start: iso(start),
      end: iso(end),
    });
    const runs = [run('AC', 74 * 60, 73 * 60), run('AL', 73.5 * 60, 70 * 60)];
    expect(recentIncidents(archive(0, runs), snapshot(NOW, {}), {})).toMatchObject([
      { ufs: ['AC', 'AL'], start: NOW - 74 * HOUR },
    ]);
  });
});
