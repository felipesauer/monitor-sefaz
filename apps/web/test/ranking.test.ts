import { describe, expect, it } from 'vitest';
import type { UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { buildRanking, rankExtremes, rankPositions, uptimeBarFloor } from '../src/lib/ranking.js';

const DOCS = ['NFe', 'CTe'];

const daily: UptimeDailyDTO = {
  v: 1,
  updatedAt: '2026-12-15T12:00:00.000Z',
  days: {
    '2026-11-30': { 'NFe:SP': [100, 100], 'NFe:MT': [50, 100] },
    '2026-12-01': { 'NFe:SP': [280, 288], 'CTe:SP': [288, 288], 'NFe:MT': [288, 288] },
    '2026-12-02': { 'NFe:SP': [288, 288], 'NFe:MT': [288, 288], 'NFe:AC': [0, 0] },
  },
};

describe('buildRanking', () => {
  it('usa o mês mais recente e lista os meses do mais novo ao mais antigo', () => {
    const ranking = buildRanking(daily, DOCS);
    expect(ranking.month).toBe('2026-12');
    expect(ranking.months).toEqual(['2026-12', '2026-11']);
  });

  it('põe a UF mais disponível primeiro, somando os documentos na nota geral', () => {
    const { rows } = buildRanking(daily, DOCS);
    expect(rows.map((r) => r.uf)).toEqual(['MT', 'SP']);
    const sp = rows[1]!;
    expect(sp.overall.percent).toBeCloseTo(((280 + 288 + 288) / (288 * 3)) * 100);
    expect(sp.overall.days).toBe(2);
    expect(sp.documents.CTe).toEqual({ percent: 100, days: 1 });
  });

  it('deixa de fora UF sem leitura e documento sem leitura vira null', () => {
    const { rows } = buildRanking(daily, DOCS);
    expect(rows.some((r) => r.uf === 'AC')).toBe(false);
    expect(rows[0]!.documents.CTe).toBeNull();
  });

  it('aceita um mês anterior e ignora um mês sem leitura', () => {
    expect(buildRanking(daily, DOCS, '2026-11').rows.map((r) => r.uf)).toEqual(['SP', 'MT']);
    expect(buildRanking(daily, DOCS, '2025-01').month).toBe('2026-12');
  });

  it('sem nenhuma leitura, não tem mês nem linhas', () => {
    expect(buildRanking({ ...daily, days: {} }, DOCS)).toEqual({
      month: null,
      months: [],
      rows: [],
      byDocument: {},
    });
  });

  it('traz cada dia do mês por UF, até o último com leitura', () => {
    const { rows } = buildRanking(daily, DOCS);
    const sp = rows.find((r) => r.uf === 'SP')!;
    expect(sp.perDay).toEqual([
      { day: '2026-12-01', ratio: (280 + 288) / (288 * 2) },
      { day: '2026-12-02', ratio: 1 },
    ]);
    const nov = buildRanking(daily, DOCS, '2026-11').rows.find((r) => r.uf === 'MT')!;
    expect(nov.perDay).toHaveLength(30);
    expect(nov.perDay[0]).toEqual({ day: '2026-11-01', ratio: null });
    expect(nov.perDay.at(-1)).toEqual({ day: '2026-11-30', ratio: 0.5 });
  });

  it('dá a mesma posição a quem empata, e a seguinte pula os empatados', () => {
    const tied: UptimeDailyDTO = {
      ...daily,
      days: {
        '2026-12-01': {
          'NFe:AC': [288, 288],
          'NFe:MT': [144, 288],
          'NFe:SP': [280, 288],
          'NFe:TO': [288, 288],
        },
      },
    };
    const { rows } = buildRanking(tied, DOCS);
    expect(rows.map((r) => [r.uf, r.position])).toEqual([
      ['AC', 1],
      ['TO', 1],
      ['SP', 3],
      ['MT', 4],
    ]);
  });

  it('soma cada documento em todas as UFs', () => {
    const { byDocument } = buildRanking(daily, DOCS);
    expect(byDocument.NFe!.percent).toBeCloseTo(((280 + 288 + 288 + 288) / (288 * 4)) * 100);
    expect(byDocument.CTe).toEqual({ percent: 100, days: 1 });
  });
});

describe('rankPositions', () => {
  it('empata pelo número que aparece na tela, com duas casas', () => {
    expect(rankPositions([99.999, 99.991, 99.98, 99.97, 99.97])).toEqual([1, 1, 3, 4, 4]);
  });

  it('100% não empata com 99,99%', () => {
    expect(rankPositions([100, 99.999])).toEqual([1, 2]);
  });
});

describe('rankExtremes', () => {
  const extremes = (rows: number[]) => rankExtremes(rows, (row) => row);

  it('traz quem divide o primeiro e o último lugar', () => {
    expect(extremes([100, 100, 99, 98, 98])).toEqual({ best: [100, 100], worst: [98, 98] });
  });

  it('com todas empatadas, ninguém é o menos disponível', () => {
    expect(extremes([100, 100])).toEqual({ best: [100, 100], worst: [] });
  });

  it('com uma linha só, não há menos disponível', () => {
    expect(extremes([100])).toEqual({ best: [100], worst: [] });
    expect(extremes([])).toEqual({ best: [], worst: [] });
  });
});

describe('uptimeBarFloor', () => {
  it('fica em 98% quando todos os documentos passam disso', () => {
    expect(uptimeBarFloor([99.1, 98.4, 100])).toBe(98);
  });

  it('desce para um ponto abaixo do pior, para nenhuma barra ficar vazia', () => {
    expect(uptimeBarFloor([97.53, 97.27, 99.14])).toBe(96);
  });

  it('sem dados, 98%', () => {
    expect(uptimeBarFloor([])).toBe(98);
  });
});
