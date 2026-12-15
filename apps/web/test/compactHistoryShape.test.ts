import { describe, expect, it } from 'vitest';
import { asCompactHistory } from '../src/lib/compactHistoryShape.js';

const ok = {
  v: 1,
  updatedAt: '2026-12-15T21:00:00.000Z',
  from: '2026-12-12T21:00:00.000Z',
  stepMs: 300_000,
  segments: { 'NFe:SP': [[1, 'OPERATIONAL', 107]] },
  latency: { 'NFe:SP': [[1, 250]] },
};

describe('asCompactHistory', () => {
  it('aceita o formato do Worker e da coleta', () => {
    expect(asCompactHistory(ok)).toBe(ok);
  });

  it('lança em formato inesperado, para quem chama cair na reserva', () => {
    expect(() => asCompactHistory(null)).toThrow();
    expect(() => asCompactHistory({ ...ok, v: 2 })).toThrow();
    expect(() => asCompactHistory({ ...ok, segments: { 'NFe:SP': 'x' } })).toThrow();
    expect(() => asCompactHistory({ ...ok, latency: { 'NFe:SP': [['a', 1]] } })).toThrow();
  });
});
