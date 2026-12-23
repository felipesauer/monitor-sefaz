import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DocumentType,
  type HistoryFileDTO,
  type ServiceStateValue,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { downsampleHistory } from '../src/historyDownsample.js';
import { loadLastState, recordLastState } from '../src/lastState.js';
import { buildNotificationEvents } from '../src/notifyEvents.js';

const START = Date.parse('2026-12-23T10:00:00Z');
const at = (round: number) => new Date(START + round * 5 * 60_000).toISOString();

const service = (state: ServiceStateValue, checkedAt: string): ServiceStatusDTO => ({
  id: 'NFe:SP',
  document: DocumentType.NFe,
  uf: 'SP',
  authorizer: 'SP',
  environment: 'production',
  state,
  cStat: null,
  xMotivo: null,
  latencyMs: 50,
  source: 'svrs',
  error: null,
  checkedAt,
});

const lastStatePath = () => join(mkdtempSync(join(tmpdir(), 'last-')), 'last-state.json');

/**
 * Roda a coleta de 5 em 5 minutos com os dois arquivos, como o `collect.ts`, e devolve os
 * avisos com a rodada em que saíram. `null` é uma rodada sem leitura do serviço.
 */
function simulate(states: (ServiceStateValue | null)[]): string[] {
  const path = lastStatePath();
  let history: HistoryFileDTO = { updatedAt: at(0), series: {} };
  const events: string[] = [];
  states.forEach((state, round) => {
    const services = state ? [service(state, at(round))] : [];
    const last = loadLastState(path, history, at(round));
    for (const e of buildNotificationEvents(last, services, undefined, at(round))) {
      events.push(`${round} ${e.type}`);
    }
    writeFileSync(path, JSON.stringify(recordLastState(last, services, at(round))));
    const points = services.map((s) => ({
      timestamp: at(round),
      state: s.state,
      cStat: s.cStat,
      latencyMs: s.latencyMs,
    }));
    history = downsampleHistory(
      {
        updatedAt: at(round),
        series: { 'NFe:SP': [...(history.series['NFe:SP'] ?? []), ...points] },
      },
      Date.parse(at(round))
    );
  });
  return events;
}

const gap = (rounds: number): null[] => Array.from({ length: rounds }, () => null);

describe('último estado conhecido', () => {
  it('serviço que caiu, voltou e ficou 2 h sem leitura não avisa a volta de novo', () => {
    expect(simulate(['OPERATIONAL', 'DOWN', 'OPERATIONAL', ...gap(24), 'OPERATIONAL'])).toEqual([
      '1 SERVICE_DOWN',
      '2 SERVICE_RECOVERED',
    ]);
  });

  it('serviço que reaparece fora do ar depois de 2 h sem leitura avisa a queda', () => {
    expect(simulate(['OPERATIONAL', 'DOWN', 'OPERATIONAL', ...gap(24), 'DOWN', 'DOWN'])).toEqual([
      '1 SERVICE_DOWN',
      '2 SERVICE_RECOVERED',
      '27 SERVICE_DOWN',
    ]);
  });

  it('uma leitura sem dados no meio não esconde a queda nem a volta', () => {
    expect(simulate(['OPERATIONAL', 'ERROR', 'DOWN'])).toEqual(['2 SERVICE_DOWN']);
    expect(simulate(['DOWN', 'ERROR', 'OPERATIONAL'])).toEqual(['2 SERVICE_RECOVERED']);
  });

  it('sem dados não é queda nem volta, por mais que dure', () => {
    const errors = Array.from({ length: 30 }, () => 'ERROR' as const);
    expect(simulate(['OPERATIONAL', ...errors, 'OPERATIONAL'])).toEqual([]);
  });

  const point = (state: ServiceStateValue, round: number) => ({
    timestamp: at(round),
    state,
    cStat: null,
    latencyMs: 1,
  });
  const history: HistoryFileDTO = {
    updatedAt: at(3),
    series: {
      'NFe:SP': [point('OPERATIONAL', 0), point('DOWN', 1), point('ERROR', 2)],
      'NFe:RJ': [point('OPERATIONAL', 2)],
      'NFe:MG': [point('ERROR', 2)],
    },
  };

  it('sem o arquivo (primeira rodada), parte do último estado conhecido do histórico', () => {
    expect(loadLastState(lastStatePath(), history, at(3)).services).toEqual({
      'NFe:SP': { state: 'DOWN', at: at(1) },
      'NFe:RJ': { state: 'OPERATIONAL', at: at(2) },
    });
  });

  it('o histórico vale onde é mais novo que o arquivo (volta de um rollback)', () => {
    const path = lastStatePath();
    const old = new Date(START - 86_400_000).toISOString();
    writeFileSync(
      path,
      JSON.stringify({
        v: 1,
        services: {
          'NFe:RJ': { state: 'DOWN', at: old },
          'NFe:SP': { state: 'OPERATIONAL', at: at(2) },
          'NFe:XX': { state: 'NOVO', at: old },
        },
      })
    );
    const log: string[] = [];

    expect(loadLastState(path, history, at(3), (m) => log.push(m)).services).toEqual({
      'NFe:RJ': { state: 'OPERATIONAL', at: at(2) },
      'NFe:SP': { state: 'OPERATIONAL', at: at(2) },
    });
    expect(log).toEqual(['last-state.json: 1 serviço(s) fora do formato, descartado(s).']);
  });

  it('esquece o serviço sem leitura há mais de 7 dias', () => {
    const later = new Date(START + 8 * 86_400_000).toISOString();
    expect(loadLastState(lastStatePath(), history, later).services).toEqual({});
  });
});
