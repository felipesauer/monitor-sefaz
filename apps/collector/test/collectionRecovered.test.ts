import { describe, expect, it } from 'vitest';
import { collectionRecoveredEvent } from '../src/collectionRecovered.js';

const PREVIOUS = '2026-12-23T12:00:00.000Z';
const after = (minutes: number) => Date.parse(PREVIOUS) + minutes * 60_000;

describe('collectionRecoveredEvent', () => {
  it('avisa da volta quando a rodada anterior tinha 30 minutos ou mais', () => {
    expect(collectionRecoveredEvent(PREVIOUS, after(130.5))).toEqual({
      type: 'COLLECTION_RECOVERED',
      occurredAt: new Date(after(130.5)).toISOString(),
      payload: { lastCollectionAt: PREVIOUS, minutes: 130 },
    });
    expect(collectionRecoveredEvent(PREVIOUS, after(30))).not.toBeNull();
  });

  it('numa coleta que só atrasou, ou sem rodada anterior legível, não avisa', () => {
    expect(collectionRecoveredEvent(PREVIOUS, after(29.9))).toBeNull();
    expect(collectionRecoveredEvent(null, after(130))).toBeNull();
    expect(collectionRecoveredEvent('ontem', after(130))).toBeNull();
  });
});
