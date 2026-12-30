import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentType, ServiceState } from '@monitor-sefaz/core';
import { describe, expect, it } from 'vitest';
import { fileReadingStore } from '../src/sefazMsReading.js';

const path = () => join(mkdtempSync(join(tmpdir(), 'reading-')), 'sefazms-reading.json');
const nf3e = {
  document: DocumentType.NF3e,
  state: ServiceState.Operational,
  checkedAt: '2026-12-21T15:14:05+00:00',
};

describe('fileReadingStore', () => {
  it('a leitura de uma coleta vale na seguinte', () => {
    const file = path();
    fileReadingStore(file).save([nf3e]);
    expect(fileReadingStore(file).load()).toEqual([nf3e]);
  });

  it('arquivo ausente ou inválido é não ter leitura', () => {
    const file = path();
    expect(fileReadingStore(file).load()).toEqual([]);
    for (const bad of ['{', 'null', '{}', '[null, 1, {"document":"NF3e"}]']) {
      writeFileSync(file, bad);
      expect(fileReadingStore(file).load()).toEqual([]);
    }
  });

  it('descarta só o serviço com estado desconhecido', () => {
    const file = path();
    writeFileSync(file, JSON.stringify([{ ...nf3e, state: 'AZUL' }, nf3e]));
    expect(fileReadingStore(file).load()).toEqual([nf3e]);
  });
});
