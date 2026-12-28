import { describe, expect, it } from 'vitest';
import {
  countsAsIncident,
  emptyIncidentArchive,
  incidentArchiveSchema,
  pruneIncidentArchive,
  recordIncidentRound,
  seedIncidentsFromHistory,
  type HistoryFileDTO,
} from '../src/index.js';

const T = (min: number) => new Date(Date.UTC(2026, 11, 15, 12, min)).toISOString();

describe('countsAsIncident', () => {
  it('só fora do ar e instável abrem trecho', () => {
    expect(countsAsIncident('DOWN')).toBe(true);
    expect(countsAsIncident('SLOWDOWN')).toBe(true);
    expect(countsAsIncident('OPERATIONAL')).toBe(false);
    expect(countsAsIncident('CONTINGENCY')).toBe(false);
    expect(countsAsIncident('ERROR')).toBe(false);
  });
});

describe('recordIncidentRound', () => {
  it('abre, agrava e fecha um trecho; "sem dados" não abre nem fecha', () => {
    let a = emptyIncidentArchive();
    a = recordIncidentRound(a, [{ id: 'NFe:RS', authorizer: 'SVRS', state: 'SLOWDOWN' }], T(0));
    expect(a.since).toBe(T(0));
    a = recordIncidentRound(a, [{ id: 'NFe:RS', authorizer: 'SVRS', state: 'DOWN' }], T(5));
    a = recordIncidentRound(a, [{ id: 'NFe:RS', authorizer: 'SVRS', state: 'ERROR' }], T(10));
    expect(a.runs).toEqual([
      {
        id: 'NFe:RS',
        authorizer: 'SVRS',
        state: 'DOWN',
        start: T(0),
        end: null,
        lastReadAt: T(5),
      },
    ]);
    a = recordIncidentRound(a, [{ id: 'NFe:RS', authorizer: 'SVRS', state: 'OPERATIONAL' }], T(15));
    a = recordIncidentRound(a, [{ id: 'NFe:RS', authorizer: 'SVRS', state: 'DOWN' }], T(20));
    expect(a.runs).toEqual([
      { id: 'NFe:RS', authorizer: 'SVRS', state: 'DOWN', start: T(0), end: T(15) },
      { id: 'NFe:RS', authorizer: 'SVRS', state: 'DOWN', start: T(20), end: null },
    ]);
    expect(a.since).toBe(T(0));
    expect(a.updatedAt).toBe(T(20));
    expect(incidentArchiveSchema.parse(a)).toEqual(a);
  });

  it('contingência fecha o trecho: o serviço volta a emitir pelo SVC', () => {
    let a = emptyIncidentArchive();
    a = recordIncidentRound(a, [{ id: 'NFe:MT', authorizer: 'MT', state: 'DOWN' }], T(0));
    a = recordIncidentRound(a, [{ id: 'NFe:MT', authorizer: 'MT', state: 'CONTINGENCY' }], T(5));
    expect(a.runs[0]?.end).toBe(T(5));
  });

  describe('com o serviço que deixou de ser lido', () => {
    const H = 60;
    const ac = { id: 'NFe:AC', authorizer: 'SVRS', state: 'DOWN' as const };
    const pi = { id: 'NFe:PI', authorizer: 'SVRS', state: 'OPERATIONAL' as const };
    const start = () => recordIncidentRound(emptyIncidentArchive(), [ac, pi], T(0));

    it('por menos de 24 horas, o trecho segue aberto e continua o mesmo na volta', () => {
      let a = recordIncidentRound(start(), [pi], T(5));
      a = recordIncidentRound(a, [pi], T(24 * H));
      expect(a.runs).toEqual([expect.objectContaining({ end: null, lastReadAt: T(0) })]);
      a = recordIncidentRound(a, [ac, pi], T(24 * H + 5));
      expect(a.runs).toEqual([{ ...ac, start: T(0), end: null }]);
    });

    it('depois de 24 horas, ele termina na última leitura, e a queda seguinte é outra', () => {
      let a = recordIncidentRound(start(), [pi], T(5));
      a = recordIncidentRound(a, [{ ...ac, state: 'ERROR' }, pi], T(24 * H + 5));
      expect(a.runs).toEqual([{ ...ac, start: T(0), end: T(0), lastReadAt: T(0) }]);
      expect(incidentArchiveSchema.parse(a)).toEqual(a);
      a = recordIncidentRound(a, [ac, pi], T(48 * H));
      expect(a.runs[1]).toEqual({ ...ac, start: T(48 * H), end: null });
    });

    it('com a coleta inteira parada por mais de 24 horas, termina na última rodada', () => {
      const ended = { ...ac, start: T(0), end: T(0), lastReadAt: T(0) };
      const down = recordIncidentRound(start(), [ac], T(24 * H + 5));
      expect(down.runs).toEqual([ended, { ...ac, start: T(24 * H + 5), end: null }]);
      const up = recordIncidentRound(start(), [{ ...ac, state: 'OPERATIONAL' }], T(24 * H + 5));
      expect(up.runs).toEqual([ended]);
      // Dentro do limite, nada muda: a volta é a primeira rodada que a viu.
      const soon = recordIncidentRound(start(), [{ ...ac, state: 'OPERATIONAL' }], T(3 * H));
      expect(soon.runs).toEqual([{ ...ac, start: T(0), end: T(3 * H) }]);
    });
  });

  it('não altera o arquivo recebido', () => {
    const a = recordIncidentRound(
      emptyIncidentArchive(),
      [{ id: 'X:SP', authorizer: 'SP', state: 'DOWN' }],
      T(0)
    );
    recordIncidentRound(a, [{ id: 'X:SP', authorizer: 'SP', state: 'OPERATIONAL' }], T(5));
    expect(a.runs[0]?.end).toBeNull();
  });
});

describe('seedIncidentsFromHistory', () => {
  const point = (timestamp: string, state: 'OPERATIONAL' | 'DOWN') => ({
    timestamp,
    state,
    cStat: null,
    latencyMs: 1,
  });
  const history: HistoryFileDTO = {
    updatedAt: T(30),
    series: {
      'NFe:SP': [point(T(0), 'OPERATIONAL'), point(T(10), 'DOWN'), point(T(20), 'OPERATIONAL')],
      'CTe:SP': [point(T(5), 'DOWN')],
      'Sem:XX': [point(T(5), 'DOWN')],
    },
  };
  const authorizerOf = (id: string) => (id.endsWith(':SP') ? 'SP' : undefined);

  it('começa o arquivo vazio a partir do histórico', () => {
    const a = seedIncidentsFromHistory(emptyIncidentArchive(), history, authorizerOf);
    expect(a.since).toBe(T(0));
    expect(a.runs).toEqual([
      { id: 'CTe:SP', authorizer: 'SP', state: 'DOWN', start: T(5), end: null },
      { id: 'NFe:SP', authorizer: 'SP', state: 'DOWN', start: T(10), end: T(20) },
    ]);
  });

  it('a rodada seguinte à semente mantém o começo da queda em andamento', () => {
    const seeded = seedIncidentsFromHistory(emptyIncidentArchive(), history, authorizerOf);
    const next = recordIncidentRound(
      seeded,
      [{ id: 'CTe:SP', authorizer: 'SP', state: 'DOWN' }],
      T(35)
    );
    expect(next.runs.filter((r) => r.id === 'CTe:SP')).toEqual([
      { id: 'CTe:SP', authorizer: 'SP', state: 'DOWN', start: T(5), end: null },
    ]);
  });

  it('não mexe num arquivo que já existe', () => {
    const existing = recordIncidentRound(emptyIncidentArchive(), [], T(40));
    expect(seedIncidentsFromHistory(existing, history, authorizerOf)).toBe(existing);
  });
});

describe('pruneIncidentArchive', () => {
  it('tira trechos que terminaram há mais de 90 dias e mantém os abertos', () => {
    const day = 86_400_000;
    const now = '2026-12-15T12:00:00.000Z';
    const ago = (d: number) => new Date(Date.parse(now) - d * day).toISOString();
    const a = pruneIncidentArchive(
      {
        v: 1,
        since: ago(120),
        updatedAt: now,
        runs: [
          { id: 'A:SP', authorizer: 'SP', state: 'DOWN', start: ago(100), end: ago(95) },
          { id: 'B:SP', authorizer: 'SP', state: 'DOWN', start: ago(100), end: null },
          { id: 'C:SP', authorizer: 'SP', state: 'DOWN', start: ago(10), end: ago(9) },
        ],
      },
      now
    );
    expect(a.runs.map((r) => r.id)).toEqual(['B:SP', 'C:SP']);
    expect(a.since).toBe(ago(90));
  });
});
