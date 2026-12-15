import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyUptimeDaily, type HistoryFileDTO } from '@monitor-sefaz/contracts';
import { loadUptimeDaily, updateUptimeDaily } from '../src/uptimeDaily.js';

const history: HistoryFileDTO = {
  updatedAt: '2026-12-15T12:00:00.000Z',
  series: {
    'NFe:SP': [
      { timestamp: '2026-12-14T15:00:00.000Z', state: 'DOWN', cStat: null, latencyMs: 1 },
      { timestamp: '2026-12-15T11:55:00.000Z', state: 'OPERATIONAL', cStat: 107, latencyMs: 1 },
    ],
  },
};

describe('updateUptimeDaily', () => {
  it('na primeira coleta, traz os dias anteriores do histórico e soma a rodada de hoje', () => {
    const daily = updateUptimeDaily(
      emptyUptimeDaily(),
      history,
      [{ id: 'NFe:SP', state: 'OPERATIONAL' }],
      '2026-12-15T12:00:00.000Z'
    );
    expect(daily.days).toEqual({
      '2026-12-14': { 'NFe:SP': [0, 1] },
      '2026-12-15': { 'NFe:SP': [1, 1] },
    });
  });

  it('nas seguintes, só soma a rodada', () => {
    const first = updateUptimeDaily(
      emptyUptimeDaily(),
      history,
      [{ id: 'NFe:SP', state: 'OPERATIONAL' }],
      '2026-12-15T12:00:00.000Z'
    );
    const second = updateUptimeDaily(
      first,
      history,
      [{ id: 'NFe:SP', state: 'DOWN' }],
      '2026-12-15T12:05:00.000Z'
    );
    expect(second.days['2026-12-14']).toEqual({ 'NFe:SP': [0, 1] });
    expect(second.days['2026-12-15']).toEqual({ 'NFe:SP': [1, 2] });
  });
});

describe('loadUptimeDaily', () => {
  const dir = mkdtempSync(join(tmpdir(), 'uptime-daily-'));

  it('arquivo ausente ou ilegível começa vazio', () => {
    expect(loadUptimeDaily(join(dir, 'nao-existe.json'))).toEqual(emptyUptimeDaily());
    const broken = join(dir, 'quebrado.json');
    writeFileSync(broken, '{"v":2}');
    expect(loadUptimeDaily(broken)).toEqual(emptyUptimeDaily());
  });

  it('lê o arquivo da coleta anterior', () => {
    const path = join(dir, 'ok.json');
    const daily = { v: 1, updatedAt: 'x', days: { '2026-12-15': { 'NFe:SP': [1, 1] } } };
    writeFileSync(path, JSON.stringify(daily));
    expect(loadUptimeDaily(path)).toEqual(daily);
  });
});
