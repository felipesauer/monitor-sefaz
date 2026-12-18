import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadHistory } from '../src/historyFile.js';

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
