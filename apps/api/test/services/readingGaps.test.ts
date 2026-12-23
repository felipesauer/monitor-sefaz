import { describe, expect, it } from 'vitest';
import type { HistoryPointDTO } from '@monitor-sefaz/contracts';
import { maxReadingGap, MIN_READING_GAP_MS } from '../../src/services/readingGaps.js';

const MIN = 60_000;
const at = (minutes: number): HistoryPointDTO => ({
  timestamp: new Date(Date.parse('2026-12-23T00:00:00Z') + minutes * MIN).toISOString(),
  state: 'OPERATIONAL',
  cStat: 107,
  latencyMs: 100,
});
const every = (step: number, count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => at(from + i * step));

describe('maxReadingGap', () => {
  it('acompanha o intervalo da coleta: três vezes o normal, e nunca menos que 15 minutos', () => {
    expect(maxReadingGap({ a: every(5, 20) })).toBe(MIN_READING_GAP_MS);
    expect(maxReadingGap({ a: every(1, 20) })).toBe(MIN_READING_GAP_MS);
    expect(maxReadingGap({ a: every(60, 20) })).toBe(180 * MIN);
  });

  it('a noite de um cron de horário comercial não muda o intervalo normal', () => {
    const days = [...every(10, 60), ...every(10, 60, 24 * 60)];
    expect(maxReadingGap({ a: days })).toBe(30 * MIN);
  });

  it('usa o serviço com mais leituras, e não o que a fonte quase não traz', () => {
    expect(maxReadingGap({ raro: every(600, 3), normal: every(10, 30) })).toBe(30 * MIN);
  });

  it('com duas leituras antes do servidor parar e uma depois, o buraco não vira o normal', () => {
    expect(maxReadingGap({ a: [at(0), at(5), at(605)] })).toBe(MIN_READING_GAP_MS);
  });

  it('sem histórico, vale o piso', () => {
    expect(maxReadingGap({})).toBe(MIN_READING_GAP_MS);
    expect(maxReadingGap({ a: [at(0)] })).toBe(MIN_READING_GAP_MS);
  });
});
