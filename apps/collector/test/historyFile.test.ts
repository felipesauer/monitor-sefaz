import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { HistoryPointDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import { appendHistory, loadHistory } from '../src/historyFile.js';

const point = (source: string) => ({
  timestamp: '2026-12-17T20:15:00.000Z',
  state: 'OPERATIONAL',
  cStat: 107,
  latencyMs: 0,
  source,
});

function fileWith(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'history-')), 'history.json');
  writeFileSync(path, content);
  return path;
}

describe('loadHistory', () => {
  it('mantém a fonte que esta versão não conhece, para não apagá-la ao gravar de volta', () => {
    const file = {
      updatedAt: '2026-12-17T20:15:00.000Z',
      series: { 'BPe:SP': [point('fonte-nova')] },
    };

    const history = loadHistory(fileWith(JSON.stringify(file)));

    expect(history).toEqual(file);
  });

  it('recomeça vazio quando o arquivo não existe', () => {
    expect(loadHistory(join(tmpdir(), 'nao-existe', 'history.json')).series).toEqual({});
  });

  it('recomeça vazio quando o arquivo está fora do contrato', () => {
    const file = { updatedAt: '2026-12-17T20:15:00.000Z', series: { 'BPe:SP': [{ state: 7 }] } };

    expect(loadHistory(fileWith(JSON.stringify(file))).series).toEqual({});
  });
});

describe('appendHistory', () => {
  const HOUR = 60 * 60_000;
  const NOW = '2026-12-24T12:00:00.000Z';
  const ago = (hours: number): HistoryPointDTO => ({
    timestamp: new Date(Date.parse(NOW) - hours * HOUR).toISOString(),
    state: 'OPERATIONAL',
    cStat: 107,
    latencyMs: 90,
    source: 'svrs',
  });
  const service = {
    id: 'NFe:SP',
    document: DocumentType.NFe,
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state: 'DOWN',
    cStat: 109,
    xMotivo: null,
    latencyMs: 120,
    source: 'availability',
    error: null,
    checkedAt: NOW,
  } satisfies ServiceStatusDTO;

  it('acrescenta a rodada e tira o ponto fora da retenção', () => {
    const before = { updatedAt: ago(1).timestamp, series: { 'NFe:SP': [ago(3), ago(2), ago(1)] } };
    const history = appendHistory(before, [service], NOW, 2 * HOUR);
    expect(history.updatedAt).toBe(NOW);
    expect(history.series['NFe:SP']).toEqual([
      ago(2),
      ago(1),
      { timestamp: NOW, state: 'DOWN', cStat: 109, latencyMs: 120, source: 'availability' },
    ]);
    expect(before.series['NFe:SP']).toHaveLength(3);
  });

  it('o serviço que sumiu da coleta fica até o último ponto dele vencer', () => {
    const before = { updatedAt: NOW, series: { 'CTe:MT': [ago(3), ago(1)], 'BPe:MT': [ago(3)] } };
    expect(appendHistory(before, [], NOW, 2 * HOUR).series).toEqual({ 'CTe:MT': [ago(1)] });
  });
});
