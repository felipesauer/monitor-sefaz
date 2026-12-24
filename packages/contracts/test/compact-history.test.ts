import { describe, it, expect } from 'vitest';
import {
  appendObservations,
  compactFromSeries,
  compactHistorySchema,
  emptyCompactHistory,
  expandAllSeries,
  expandCompactHistory,
  LATENCY_BUCKET_MS,
  pruneCompactHistory,
  type HistoryObservation,
} from '../src/compact-history.js';

const STEP = 5 * 60 * 1000;
const T0 = Date.parse('2026-09-01T00:00:00.000Z');

function obs(state: string, latencyMs = 100, cStat: number | null = 107): HistoryObservation[] {
  return [{ id: 'NFe:SP', state: state as HistoryObservation['state'], cStat, latencyMs }];
}

/** Aplica N rodadas seguidas na cadência nominal. */
function runRounds(states: string[], startMs = T0) {
  let h = emptyCompactHistory(new Date(startMs).toISOString(), STEP);
  states.forEach((state, i) => {
    h = appendObservations(h, obs(state), startMs + i * STEP);
  });
  return h;
}

describe('appendObservations', () => {
  it('cria um segmento na primeira observação', () => {
    const h = appendObservations(
      emptyCompactHistory(new Date(T0).toISOString(), STEP),
      obs('OPERATIONAL'),
      T0
    );
    expect(h.segments['NFe:SP']).toEqual([[T0, 'OPERATIONAL', 107]]);
  });

  it('NÃO cria segmento novo enquanto o estado não muda', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL', 'OPERATIONAL', 'OPERATIONAL']);
    // É esta compressão que viabiliza a coleta de 5 em 5 minutos num só blob.
    expect(h.segments['NFe:SP']).toHaveLength(1);
  });

  it('cria segmento novo quando o estado muda, no instante da mudança', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL', 'DOWN']);
    expect(h.segments['NFe:SP']).toHaveLength(2);
    expect(h.segments['NFe:SP']![1]).toEqual([T0 + 2 * STEP, 'DOWN', 107]);
  });

  it('cria segmento novo quando só o cStat muda', () => {
    let h = appendObservations(
      emptyCompactHistory(new Date(T0).toISOString(), STEP),
      obs('OPERATIONAL', 100, 107),
      T0
    );
    h = appendObservations(h, obs('OPERATIONAL', 100, 108), T0 + STEP);
    expect(h.segments['NFe:SP']).toHaveLength(2);
  });

  it('agrega latência no bucket da hora corrente', () => {
    let h = appendObservations(
      emptyCompactHistory(new Date(T0).toISOString(), STEP),
      obs('OPERATIONAL', 100),
      T0
    );
    h = appendObservations(h, obs('OPERATIONAL', 200), T0 + STEP);
    expect(h.latency['NFe:SP']).toEqual([[T0, 150]]);
  });

  it('a média da hora dá o mesmo peso a cada leitura, como no arquivo do site', () => {
    const readings = [...Array.from({ length: 11 }, () => 100), 2_000];
    const h = readings.reduce(
      (acc, ms, i) => appendObservations(acc, obs('OPERATIONAL', ms), T0 + i * STEP),
      emptyCompactHistory(new Date(T0).toISOString(), STEP)
    );
    expect(h.latency['NFe:SP']).toEqual([[T0, 258]]);
    const points = readings.map((latencyMs, i) => ({
      timestamp: new Date(T0 + i * STEP).toISOString(),
      state: 'OPERATIONAL' as const,
      cStat: 107,
      latencyMs,
    }));
    const file = compactFromSeries({ 'NFe:SP': points }, h.updatedAt, STEP);
    expect(file.latency).toEqual(h.latency);

    // O gravado antes não tem a contagem: vale uma leitura por rodada desde o começo da hora.
    const { latencySamples, ...legacy } = appendObservations(
      runRounds(Array.from({ length: 11 }, () => 'OPERATIONAL')),
      [],
      T0 + 10 * STEP
    );
    expect(latencySamples).toEqual({ 'NFe:SP': 11 });
    const next = appendObservations(
      compactHistorySchema.parse(legacy),
      obs('OPERATIONAL', 2_000),
      T0 + 11 * STEP
    );
    expect(next.latency['NFe:SP']).toEqual([[T0, 258]]);
  });

  it('abre bucket novo quando vira a hora', () => {
    let h = appendObservations(
      emptyCompactHistory(new Date(T0).toISOString(), STEP),
      obs('OPERATIONAL', 100),
      T0
    );
    h = appendObservations(h, obs('OPERATIONAL', 300), T0 + LATENCY_BUCKET_MS);
    expect(h.latency['NFe:SP']).toEqual([
      [T0, 100],
      [T0 + LATENCY_BUCKET_MS, 300],
    ]);
  });

  it('avança updatedAt para o instante da rodada', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL']);
    expect(h.updatedAt).toBe(new Date(T0 + STEP).toISOString());
  });

  it('produz uma estrutura válida contra o schema', () => {
    expect(compactHistorySchema.safeParse(runRounds(['OPERATIONAL', 'DOWN'])).success).toBe(true);
  });
});

describe('pruneCompactHistory', () => {
  it('descarta segmentos e buckets fora da janela', () => {
    const h = runRounds(['OPERATIONAL', 'DOWN', 'OPERATIONAL'], T0);
    const pruned = pruneCompactHistory(h, STEP); // janela de 1 passo
    expect(pruned.segments['NFe:SP']!.every((s) => s[0] >= T0 + STEP)).toBe(true);
  });

  it('PRESERVA o último segmento anterior ao corte, deslocado para a borda', () => {
    // Um serviço estável há dias tem seu único segmento muito antes do corte.
    // Se ele sumisse, o gráfico começaria "sem dados" em vez de "no ar".
    const h = runRounds(Array.from({ length: 101 }, () => 'OPERATIONAL'));
    const pruned = pruneCompactHistory(h, 10 * STEP);
    const cutoff = Date.parse(h.updatedAt) - 10 * STEP;
    expect(pruned.segments['NFe:SP']).toEqual([[cutoff, 'OPERATIONAL', 107]]);
  });

  it('avança from para a borda da janela', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL', 'OPERATIONAL']);
    const pruned = pruneCompactHistory(h, STEP);
    expect(Date.parse(pruned.from)).toBe(Date.parse(h.updatedAt) - STEP);
  });
});

describe('expandCompactHistory', () => {
  it('expande numa grade regular, repetindo o estado vigente', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL', 'OPERATIONAL']);
    const points = expandCompactHistory(h, 'NFe:SP');
    expect(points).toHaveLength(3);
    expect(points.every((p) => p.state === 'OPERATIONAL')).toBe(true);
  });

  it('reconstrói a fração de tempo fora do ar', () => {
    // 2 rodadas no ar, 2 fora, 2 no ar → 1/3 do tempo indisponível.
    const h = runRounds([
      'OPERATIONAL',
      'OPERATIONAL',
      'DOWN',
      'DOWN',
      'OPERATIONAL',
      'OPERATIONAL',
    ]);
    const points = expandCompactHistory(h, 'NFe:SP');
    const down = points.filter((p) => p.state === 'DOWN').length;
    expect(points).toHaveLength(6);
    expect(down).toBe(2);
  });

  it('respeita a resolução pedida', () => {
    const h = runRounds(Array(24).fill('OPERATIONAL'));
    const grosso = expandCompactHistory(h, 'NFe:SP', { stepMs: LATENCY_BUCKET_MS });
    // 24 rodadas de 5 min = ~2h de janela → 3 pontos na grade horária.
    expect(grosso.length).toBeLessThan(5);
  });

  describe('worstState', () => {
    const states = (rounds: string[]) =>
      expandCompactHistory(runRounds(rounds), 'NFe:SP', {
        stepMs: LATENCY_BUCKET_MS,
        worstState: true,
      });
    const up = (n: number) => Array(n).fill('OPERATIONAL') as string[];

    it('uma queda entre dois pontos fica no ponto que abre o intervalo', () => {
      const points = states([...up(14), 'DOWN', 'DOWN', ...up(20)]);
      expect(points.map((p) => p.state)).toEqual(up(3));
      expect(points.map((p) => p.worstState)).toEqual(['OPERATIONAL', 'DOWN', 'OPERATIONAL']);
    });

    it('a queda que começou depois do último ponto entra nele', () => {
      const points = states([...up(15), 'SLOWDOWN']);
      expect(points.map((p) => p.worstState)).toEqual(['OPERATIONAL', 'SLOWDOWN']);
    });

    it('a mudança no instante do ponto seguinte é dele, e não do anterior', () => {
      const points = states([...up(12), 'DOWN']);
      expect(points.map((p) => p.worstState)).toEqual(['OPERATIONAL', 'DOWN']);
    });

    it('"sem dados" só fica no intervalo sem nenhuma leitura', () => {
      const error = (n: number) => Array(n).fill('ERROR') as string[];
      const points = states(['CONTINGENCY', ...error(12), ...up(1), ...error(22)]);
      expect(points.map((p) => p.worstState)).toEqual(['CONTINGENCY', 'OPERATIONAL', 'ERROR']);
    });

    it('sem a opção, os pontos não mudam', () => {
      const h = runRounds([...up(14), 'DOWN', ...up(10)]);
      const plain = expandCompactHistory(h, 'NFe:SP', { stepMs: LATENCY_BUCKET_MS });
      const worst = expandCompactHistory(h, 'NFe:SP', {
        stepMs: LATENCY_BUCKET_MS,
        worstState: true,
      });
      expect(plain.every((p) => !('worstState' in p))).toBe(true);
      expect(worst.map(({ worstState: _, ...p }) => p)).toEqual(plain);
    });
  });

  it('recorta pela janela pedida', () => {
    const h = runRounds(Array(12).fill('OPERATIONAL'));
    const to = Date.parse(h.updatedAt);
    const points = expandCompactHistory(h, 'NFe:SP', { fromMs: to - 2 * STEP, toMs: to });
    expect(points).toHaveLength(3);
  });

  it('devolve vazio para um id desconhecido', () => {
    expect(expandCompactHistory(runRounds(['OPERATIONAL']), 'NFe:XX')).toEqual([]);
  });

  it('atribui a latência do bucket correspondente', () => {
    const h = runRounds(['OPERATIONAL', 'OPERATIONAL']);
    expect(expandCompactHistory(h, 'NFe:SP')[0]!.latencyMs).toBe(100);
  });
});

describe('expandAllSeries', () => {
  it('expande todas as séries presentes', () => {
    let h = emptyCompactHistory(new Date(T0).toISOString(), STEP);
    h = appendObservations(
      h,
      [
        { id: 'NFe:SP', state: 'OPERATIONAL', cStat: 107, latencyMs: 10 },
        { id: 'CTe:RS', state: 'DOWN', cStat: 109, latencyMs: 20 },
      ],
      T0
    );
    const all = expandAllSeries(h);
    expect(Object.keys(all).sort()).toEqual(['CTe:RS', 'NFe:SP']);
  });
});

describe('compactFromSeries', () => {
  const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
  const point = (min: number, state: string, latencyMs: number, cStat: number | null = 107) => ({
    timestamp: at(min),
    state: state as HistoryObservation['state'],
    cStat,
    latencyMs,
  });

  it('abre segmento só quando o estado muda e faz a média exata por hora', () => {
    const file = compactFromSeries(
      {
        'NFe:SP': [
          point(70, 'DOWN', 900, 109),
          point(0, 'OPERATIONAL', 100),
          point(5, 'OPERATIONAL', 200),
          point(10, 'OPERATIONAL', 600),
        ],
      },
      at(70),
      STEP
    );
    expect(compactHistorySchema.parse(file)).toEqual(file);
    expect(file.from).toBe(at(0));
    expect(file.segments['NFe:SP']).toEqual([
      [T0, 'OPERATIONAL', 107],
      [T0 + 70 * 60_000, 'DOWN', 109],
    ]);
    expect(file.latency['NFe:SP']).toEqual([
      [T0, 300],
      [T0 + LATENCY_BUCKET_MS, 900],
    ]);
  });

  it('volta aos mesmos estados ao expandir', () => {
    const file = compactFromSeries(
      { 'NFe:SP': [point(0, 'OPERATIONAL', 100), point(60, 'DOWN', 0, null)] },
      at(60),
      STEP
    );
    const points = expandCompactHistory(file, 'NFe:SP', { stepMs: 30 * 60_000 });
    expect(points.map((p) => p.state)).toEqual(['OPERATIONAL', 'OPERATIONAL', 'DOWN']);
  });

  it('com `maxGapMs`, o intervalo que ninguém mediu fica sem dados', () => {
    const series = {
      'NFe:SP': [
        point(0, 'OPERATIONAL', 100),
        point(5, 'DOWN', 0, null),
        point(605, 'DOWN', 0, null),
        point(615, 'OPERATIONAL', 100),
      ],
    };
    const file = compactFromSeries(series, at(615), STEP, 15 * 60_000);
    expect(file.segments['NFe:SP']).toEqual([
      [T0, 'OPERATIONAL', 107],
      [T0 + 5 * 60_000, 'DOWN', null],
      [T0 + 5 * 60_000 + STEP, 'ERROR', null],
      [T0 + 605 * 60_000, 'DOWN', null],
      [T0 + 615 * 60_000, 'OPERATIONAL', 107],
    ]);
    // Só o estado muda: ninguém inventa latência no buraco.
    expect(file.latency['NFe:SP']).toEqual(
      compactFromSeries(series, at(615), STEP).latency['NFe:SP']
    );
  });

  it('ignora séries vazias e começa no instante da coleta quando não há pontos', () => {
    const file = compactFromSeries({ 'NFe:SP': [] }, at(0), STEP);
    expect(file.segments).toEqual({});
    expect(file.from).toBe(at(0));
  });
});

describe('serviço sem leitura', () => {
  const both = (state = 'OPERATIONAL') => [
    ...obs(state),
    { id: 'NFe:AC', state: 'OPERATIONAL' as const, cStat: 107, latencyMs: 100 },
  ];
  const at = (round: number) => T0 + round * STEP;
  /** O SP é lido nas duas primeiras rodadas; o AC, em todas até `rounds`. */
  const vanished = (rounds: number, state = 'DOWN') => {
    let h = emptyCompactHistory(new Date(T0).toISOString(), STEP);
    for (let i = 0; i <= rounds; i++) {
      h = appendObservations(h, i < 2 ? both(state) : both().slice(1), at(i));
    }
    return h;
  };

  it('mantém o estado por três rodadas; depois, fica sem dados desde a última leitura', () => {
    expect(vanished(4).segments['NFe:SP']).toEqual([[T0, 'DOWN', 107]]);
    const h = vanished(5);
    expect(h.segments['NFe:SP']).toEqual([
      [T0, 'DOWN', 107],
      [at(2), 'ERROR', null],
    ]);
    expect(h.segments['NFe:AC']).toHaveLength(1);
    expect(h.unread).toEqual({ 'NFe:SP': at(1) });
    expect(vanished(20).segments['NFe:SP']).toHaveLength(2);
    expect(compactHistorySchema.parse(h)).toEqual(h);
  });

  it('na volta, o trecho sem dados termina e o serviço deixa de ser contado como ausente', () => {
    const back = appendObservations(vanished(5), both(), at(6));
    expect(back.segments['NFe:SP']!.at(-1)).toEqual([at(6), 'OPERATIONAL', 107]);
    expect(back).not.toHaveProperty('unread');
    // Uma ou duas rodadas perdidas não abrem trecho nenhum.
    expect(appendObservations(vanished(3), both('DOWN'), at(4)).segments['NFe:SP']).toHaveLength(1);
  });

  it('a coleta inteira parada também fica sem dados, com o mesmo estado na volta', () => {
    const h = appendObservations(runRounds(['DOWN', 'DOWN']), obs('DOWN'), at(30));
    expect(h.segments['NFe:SP']!.map(([ms, state]) => [ms, state])).toEqual([
      [T0, 'DOWN'],
      [at(2), 'ERROR'],
      [at(30), 'DOWN'],
    ]);
  });

  it('sai do histórico depois de uma janela inteira sem leitura', () => {
    const window = 10 * STEP;
    expect(pruneCompactHistory(vanished(11), window).segments).toHaveProperty(['NFe:SP']);
    const gone = pruneCompactHistory(vanished(12), window);
    expect(Object.keys(gone.segments)).toEqual(['NFe:AC']);
    expect(Object.keys(gone.latency)).toEqual(['NFe:AC']);
    expect(gone).not.toHaveProperty('unread');
  });
});
