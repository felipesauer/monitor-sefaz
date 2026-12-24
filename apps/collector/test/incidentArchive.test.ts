import { describe, expect, it } from 'vitest';
import { emptyIncidentArchive, type HistoryFileDTO } from '@monitor-sefaz/contracts';
import { updateIncidentArchive } from '../src/incidentArchive.js';

const T0 = '2026-12-08T12:00:00.000Z';
const T1 = '2026-12-19T12:00:00.000Z';
const rs = { id: 'BPe:RS', authorizer: 'SVRS', state: 'OPERATIONAL' as const };
const sp = { id: 'BPe:SP', authorizer: 'SP', state: 'OPERATIONAL' as const };
const history = (ids: string[]): HistoryFileDTO => ({
  updatedAt: T0,
  series: Object.fromEntries(
    ids.map((id) => [
      id,
      [{ timestamp: T0, state: 'OPERATIONAL' as const, cStat: 107, latencyMs: 0 }],
    ])
  ),
});

describe('updateIncidentArchive, readSince', () => {
  it('na primeira coleta, o since do arquivo já diz desde quando', () => {
    const first = updateIncidentArchive(emptyIncidentArchive(), history([]), [rs], T0);
    expect(first.readSince).toBeUndefined();
  });

  it('com o histórico perdido ou ilegível, ninguém passa a ser serviço novo', () => {
    const first = updateIncidentArchive(emptyIncidentArchive(), history([]), [rs], T0);
    expect(updateIncidentArchive(first, history([]), [rs, sp], T1).readSince).toBeUndefined();
  });

  it('guarda desde quando um serviço novo é lido, e mantém nas coletas seguintes', () => {
    const first = updateIncidentArchive(emptyIncidentArchive(), history([]), [rs], T0);
    const second = updateIncidentArchive(first, history(['BPe:RS']), [rs, sp], T1);
    expect(second.readSince).toEqual({ 'BPe:SP': T1 });
    const third = updateIncidentArchive(
      second,
      history(['BPe:RS', 'BPe:SP']),
      [rs, sp],
      '2026-12-19T12:05:00.000Z'
    );
    expect(third.readSince).toEqual({ 'BPe:SP': T1 });
  });
});
