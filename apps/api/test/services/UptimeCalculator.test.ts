import { describe, it, expect } from 'vitest';
import type { HistoryPointDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import { UptimeCalculator } from '../../src/services/UptimeCalculator.js';

function point(
  state: ServiceStateValue,
  latencyMs = 100,
  ts = '2026-06-02T11:00:00.000Z'
): HistoryPointDTO {
  return { timestamp: ts, state, cStat: state === 'OPERATIONAL' ? 107 : 109, latencyMs };
}

describe('UptimeCalculator', () => {
  const calc = new UptimeCalculator();

  describe('computeUptime', () => {
    it('calcula percentual e latência média dos operacionais', () => {
      const stats = calc.computeUptime([
        point('OPERATIONAL', 100),
        point('OPERATIONAL', 200),
        point('DOWN', 0),
        point('OPERATIONAL', 300),
      ]);
      expect(stats.totalChecks).toBe(4);
      expect(stats.operationalChecks).toBe(3);
      expect(stats.uptime).toBe(75);
      expect(stats.avgLatencyMs).toBe(200);
    });

    it('"sem dados" fica fora da conta: quatro no ar e duas falhas de leitura dão 100%', () => {
      const up = Array.from({ length: 4 }, () => point('OPERATIONAL'));
      const stats = calc.computeUptime([...up, point('ERROR', 15_000), point('ERROR', 15_000)]);
      expect(stats).toEqual({
        uptime: 100,
        totalChecks: 4,
        operationalChecks: 4,
        avgLatencyMs: 100,
      });
    });

    it.each([
      ['vazia', []],
      ['só com falha de leitura', [point('ERROR')]],
    ])('série %s: nenhuma checagem, e latência nula', (_name, points) => {
      expect(calc.computeUptime(points)).toEqual({
        uptime: 0,
        totalChecks: 0,
        operationalChecks: 0,
        avgLatencyMs: null,
      });
    });
  });

  describe('deriveIncidents', () => {
    it('abre incidente ao cair e fecha ao voltar a operar', () => {
      const incidents = calc.deriveIncidents('NFe:SP', [
        point('OPERATIONAL', 1, '2026-06-02T11:00:00.000Z'),
        point('DOWN', 0, '2026-06-02T11:05:00.000Z'),
        point('ERROR', 0, '2026-06-02T11:10:00.000Z'),
        point('OPERATIONAL', 1, '2026-06-02T11:15:00.000Z'),
      ]);
      expect(incidents).toHaveLength(1);
      expect(incidents[0]?.startedAt).toBe('2026-06-02T11:05:00.000Z');
      expect(incidents[0]?.endedAt).toBe('2026-06-02T11:15:00.000Z');
      expect(incidents[0]?.worstState).toBe('DOWN');
    });

    it('falha de leitura sozinha não é incidente', () => {
      expect(
        calc.deriveIncidents('NFe:SP', [
          point('OPERATIONAL'),
          point('ERROR'),
          point('ERROR'),
          point('OPERATIONAL'),
        ])
      ).toEqual([]);
    });

    it('falha de leitura no meio de uma instabilidade não a parte em duas nem vira o pior estado', () => {
      const at = (minute: string) => `2026-06-02T11:${minute}:00.000Z`;
      expect(
        calc.deriveIncidents('NFe:SP', [
          point('ERROR', 0, at('00')),
          point('SLOWDOWN', 1, at('05')),
          point('ERROR', 0, at('10')),
          point('SLOWDOWN', 1, at('15')),
          point('ERROR', 0, at('20')),
          point('CONTINGENCY', 1, at('25')),
        ])
      ).toEqual([
        {
          serviceId: 'NFe:SP',
          startedAt: at('05'),
          endedAt: at('25'),
          worstState: 'SLOWDOWN',
          lastMotivo: null,
        },
      ]);
    });

    it('mantém incidente aberto (endedAt nulo) quando ainda não recuperou', () => {
      const incidents = calc.deriveIncidents('NFe:SP', [point('OPERATIONAL', 1), point('DOWN', 0)]);
      expect(incidents).toHaveLength(1);
      expect(incidents[0]?.endedAt).toBeNull();
    });

    describe('com um intervalo que ninguém mediu', () => {
      const at = (hhmm: string) => `2026-06-02T${hhmm}:00.000Z`;
      const HOUR = 60 * 60_000;

      it('termina a queda na última leitura que a viu, e não na volta do servidor', () => {
        const points = [
          point('OPERATIONAL', 1, at('00:00')),
          point('DOWN', 0, at('00:05')),
          point('DOWN', 0, at('00:10')),
          point('OPERATIONAL', 1, at('10:10')),
        ];
        const [incident] = calc.deriveIncidents('NFe:SP', points, HOUR);
        expect(incident).toMatchObject({ startedAt: at('00:05'), endedAt: at('00:10') });
        // Sem o limite, ela teria dez horas.
        expect(calc.deriveIncidents('NFe:SP', points)[0]?.endedAt).toBe(at('10:10'));
      });

      it('segue na mesma queda se o serviço ainda está fora quando a leitura volta', () => {
        const points = [
          point('DOWN', 0, at('00:05')),
          point('DOWN', 0, at('10:05')),
          point('OPERATIONAL', 1, at('10:10')),
        ];
        const incidents = calc.deriveIncidents('NFe:SP', points, HOUR);
        expect(incidents).toHaveLength(1);
        expect(incidents[0]).toMatchObject({ startedAt: at('00:05'), endedAt: at('10:10') });
      });
    });

    it('não gera incidente quando sempre operacional', () => {
      const incidents = calc.deriveIncidents('NFe:SP', [
        point('OPERATIONAL'),
        point('OPERATIONAL'),
      ]);
      expect(incidents).toHaveLength(0);
    });
  });
});
