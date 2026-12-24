import { describe, it, expect } from 'vitest';
import {
  brasiliaMidnight,
  compareWithYesterday,
  computeTrends,
  problems24h,
  shortList,
} from '../src/lib/trends.js';
import {
  longestIncident,
  medianRecoveryMs,
  previousPeriodCount,
} from '../src/lib/incidentArchive.js';
import type { Incident } from '../src/lib/incidents.js';

const END = Date.parse('2026-12-15T15:00:00Z'); // 11h em Brasília
const at = (h: number) => new Date(END - h * 3_600_000).toISOString();
const p = (h: number, state: string, latencyMs = 100) => ({
  timestamp: at(h),
  state,
  cStat: null,
  latencyMs,
});

describe('computeTrends', () => {
  it('separa hoje de ontem no horário de Brasília, conta quedas em 24 h e ignora "sem dados"', () => {
    const t = computeTrends(
      {
        'NFe:SP': [p(30, 'DOWN'), p(5, 'SLOWDOWN'), p(1, 'OPERATIONAL')],
        'CTe:MT': [p(2, 'ERROR'), p(1, 'OPERATIONAL')],
        'MDFe:BA': [p(13, 'DOWN'), p(1, 'CONTINGENCY')],
      } as never,
      END
    );
    // 13h atrás é 23h do dia 14 em Brasília: entra nas 24 h (como na barra de
    // horas), mas a disponibilidade dela conta para ontem. 30h atrás fica fora.
    expect(t.failed24h).toBe(2);
    expect(t.availabilityToday).toBeCloseTo(75);
    expect(t.availabilityYesterday).toBe(0);
    expect(t.hourly).toHaveLength(24);
    expect(t.hourly[23]).toBe('CONTINGENCY');
    expect(t.hourly[19]).toBe('SLOWDOWN');
    expect(t.hourly[11]).toBe('DOWN');
    expect(t.hourly[0]).toBeNull();
  });

  it('filtra as séries e tira a média do tempo de acesso por hora e em 3 dias', () => {
    const t = computeTrends(
      {
        'NFe:SP': [
          p(70, 'OPERATIONAL', 1000),
          p(80, 'OPERATIONAL', 9999),
          p(1, 'OPERATIONAL', 300),
          p(0.5, 'OPERATIONAL', 500),
        ],
        'NFe:MT': [p(1, 'OPERATIONAL', 9999)],
        'NFe:RJ': [p(200, 'OPERATIONAL', 5000)],
      } as never,
      END,
      (id) => id.endsWith(':SP')
    );
    expect(t.latencyHourly[23]).toBe(400);
    expect(t.latencyHourly[0]).toBeNull();
    expect(t.latency3d).toBe(600);
  });

  it('conta o pior estado da hora sem mudar a disponibilidade', () => {
    const t = computeTrends(
      {
        'NFe:SP': [{ ...p(5, 'OPERATIONAL'), worstState: 'DOWN' }, p(1, 'OPERATIONAL')],
        // A hora teve leitura boa, mas não neste instante: continua fora da disponibilidade.
        'NFe:MT': [{ ...p(3, 'ERROR'), worstState: 'OPERATIONAL' }, p(1, 'ERROR')],
      } as never,
      END
    );
    expect(t.failed24h).toBe(1);
    expect(t.hourly[19]).toBe('DOWN');
    expect(t.hourly[21]).toBe('OPERATIONAL');
    expect(t.availabilityToday).toBe(100);
  });

  it('sem leitura fica sem número', () => {
    const t = computeTrends({}, END);
    expect(t.availabilityToday).toBeNull();
    expect(t.latency3d).toBeNull();
    expect(t.failed24h).toBe(0);
  });
});

describe('textos de contexto', () => {
  it('problemas em 24 h', () => {
    expect(problems24h(0)).toBe('Nenhum problema em 24 h');
    expect(problems24h(1)).toBe('1 com problema em 24 h');
    expect(problems24h(4)).toBe('4 com problema em 24 h');
  });

  it('meia-noite de Brasília', () => {
    expect(new Date(brasiliaMidnight(END)).toISOString()).toBe('2026-12-15T03:00:00.000Z');
  });

  it('compara com ontem em pontos percentuais', () => {
    expect(compareWithYesterday(99.9, 99.92)).toEqual({ text: 'igual a ontem', tone: 'neutral' });
    expect(compareWithYesterday(99.5, 99.8)?.text).toBe('0,3 ponto abaixo de ontem');
    expect(compareWithYesterday(100, 99.8)).toEqual({
      text: '0,2 ponto acima de ontem',
      tone: 'ok',
    });
    expect(compareWithYesterday(null, 99)).toBeNull();
  });

  it('lista curta', () => {
    expect(shortList([])).toBe('');
    expect(shortList(['BA'])).toBe('BA');
    expect(shortList(['BA', 'MT'])).toBe('BA e MT');
    expect(shortList(['BA', 'MT', 'SP'])).toBe('BA, MT e SP');
    expect(shortList(['BA', 'MT', 'SP', 'RJ', 'PR'])).toBe('BA, MT e mais 3');
  });
});

describe('ocorrências: contexto dos números', () => {
  const DAY = 86_400_000;
  const inc = (start: number, end: number | null, uf = 'BA', document = 'NFe'): Incident => ({
    document,
    authorizer: 'X',
    ufs: [uf],
    state: 'DOWN',
    start,
    end,
  });

  it('mediana do tempo até voltar e a mais longa', () => {
    const list = [inc(0, 10), inc(0, 30), inc(0, 20), inc(5, null)];
    expect(medianRecoveryMs(list)).toBe(20);
    expect(medianRecoveryMs([inc(0, null)])).toBeNull();
    expect(longestIncident(list, 100)).toBe(list[3]);
    expect(longestIncident([], 100)).toBeNull();
  });

  it('conta o período anterior só quando o arquivo o cobre inteiro', () => {
    const now = 100 * DAY;
    const list = [
      inc(now - 40 * DAY, null),
      inc(now - 50 * DAY, null, 'MT'),
      inc(now - 5 * DAY, null),
    ];
    expect(previousPeriodCount(list, {}, now, 30, now - 90 * DAY)).toBe(2);
    expect(previousPeriodCount(list, { document: 'CTe' }, now, 30, now - 90 * DAY)).toBe(0);
    expect(previousPeriodCount(list, {}, now, 30, now - 45 * DAY)).toBeNull();
  });
});
