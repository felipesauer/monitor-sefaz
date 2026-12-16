import { describe, expect, it } from 'vitest';
import { formatDate, formatTimeFrom } from '../src/lib/time.js';

// 12/12 20:05 e 14/12 16:01 no horário de Brasília (UTC-3).
const start = Date.UTC(2026, 11, 12, 23, 5);
const end = Date.UTC(2026, 11, 14, 19, 1);

describe('formatTimeFrom', () => {
  it('só a hora quando o início cai no mesmo dia', () => {
    expect(formatTimeFrom(Date.UTC(2026, 11, 14, 12, 0), end)).toBe('09:00');
  });

  it('data e hora quando a ocorrência atravessa a meia-noite', () => {
    expect(formatTimeFrom(start, end)).toBe('12/12 20:05');
  });

  it('formatDate dá dia e mês', () => {
    expect(formatDate(end)).toBe('14/12');
  });
});
