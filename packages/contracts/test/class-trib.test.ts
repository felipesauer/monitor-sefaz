import { describe, expect, it } from 'vitest';
import { classTribFileSchema } from '../src/index.js';

const file = {
  v: 1,
  since: '2026-12-22T11:00:00.000Z',
  readAt: '2026-12-23T11:00:00.000Z',
  attemptedAt: '2026-12-23T11:00:00.000Z',
  failures: 0,
  columns: { cst: ['IndExigeTrib'], classTrib: ['IndNfe'] },
  rows: [
    { code: '000', name: 'Tributação integral', indicators: ['IndExigeTrib'] },
    { code: '000001', name: 'Situações tributadas', validTo: null, indicators: ['IndNfe'] },
  ],
  changes: [],
};

describe('classTribFileSchema', () => {
  it('aceita uma linha sem as colunas opcionais e ignora campo que não conhece', () => {
    const parsed = classTribFileSchema.parse({ ...file, futuro: true });
    expect(parsed).toEqual(file);
  });

  it('recusa uma linha sem código', () => {
    const rows = [{ name: 'Sem código', indicators: [] }];
    expect(classTribFileSchema.safeParse({ ...file, rows }).success).toBe(false);
  });
});
