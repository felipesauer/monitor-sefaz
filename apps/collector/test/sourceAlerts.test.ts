import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SourceHealthDTO } from '@monitor-sefaz/contracts';
import { loadNotifierState } from '../src/notifierState.js';
import {
  planSourceAlerts,
  type SourceAlerts,
  type SourceDegradedRounds,
} from '../src/sourceAlerts.js';

const START = Date.parse('2026-12-23T00:00:00Z');
const at = (round: number) => new Date(START + round * 5 * 60_000).toISOString();

const src = (
  source: SourceHealthDTO['source'],
  official: boolean,
  degraded: boolean
): SourceHealthDTO => ({
  source,
  official,
  collected: degraded ? 0 : 100,
  expected: 135,
  coverage: degraded ? 0 : 0.74,
  degraded,
});

/** Roda as coletas com o estado que o `collect.ts` guarda; devolve as rodadas com aviso. */
function simulate(degraded: boolean[], source: SourceHealthDTO['source'] = 'svrs'): number[] {
  let alerts: SourceAlerts = {};
  let rounds: SourceDegradedRounds = {};
  const sent: number[] = [];
  degraded.forEach((isDegraded, round) => {
    const plan = planSourceAlerts([src(source, true, isDegraded)], alerts, rounds, at(round));
    const next = { ...alerts };
    for (const recovered of plan.recovered) delete next[recovered];
    for (const event of plan.events) {
      if (event.type === 'SOURCE_RECOVERED') continue;
      next[event.source!] = at(round);
      sent.push(round);
    }
    alerts = next;
    rounds = plan.rounds;
  });
  return sent;
}

const down = (rounds: number) => Array.from({ length: rounds }, () => true);

describe('avisos de fonte degradada', () => {
  it('um dia inteiro degradada dá o primeiro aviso em meia hora e um lembrete a cada 6 h', () => {
    expect(simulate(down(288))).toEqual([5, 77, 149, 221]);
  });

  it('vale também para a página da Receita', () => {
    expect(simulate(down(6), 'availability')).toEqual([5]);
  });

  it('a falha curta não avisa, nem somada a outra', () => {
    expect(simulate([...down(5), false, ...down(5), false])).toEqual([]);
  });

  it('depois que a fonte volta, a próxima queda conta do zero', () => {
    expect(simulate([...down(7), false, ...down(6)])).toEqual([5, 13]);
  });

  it('avisa a volta de uma fonte que tinha sido avisada, uma vez', () => {
    const plan = planSourceAlerts([src('svrs', true, false)], { svrs: at(0) }, { svrs: 9 }, at(5));
    expect(plan.events.map((e) => [e.type, e.source])).toEqual([['SOURCE_RECOVERED', 'svrs']]);
    expect(plan.recovered).toEqual(['svrs']);
    expect(plan.rounds).toEqual({});
    expect(planSourceAlerts([src('svrs', true, false)], {}, {}, at(6)).events).toEqual([]);
  });

  it('só avisa fonte oficial', () => {
    const { events, recovered, rounds } = planSourceAlerts(
      [src('svrs', true, true), src('integranotas', false, true)],
      {},
      { svrs: 5, integranotas: 5 },
      at(0)
    );
    expect(events).toEqual([
      {
        type: 'SOURCE_DEGRADED',
        source: 'svrs',
        occurredAt: at(0),
        payload: { coverage: 0, collected: 0, expected: 135 },
      },
    ]);
    expect(recovered).toEqual([]);
    expect(rounds).toEqual({ svrs: 6 });
  });

  it('sem o diagnóstico das fontes, nada a avisar nem a esquecer', () => {
    expect(planSourceAlerts(undefined, { svrs: at(0) }, { svrs: 3 }, at(1))).toEqual({
      events: [],
      recovered: [],
      rounds: { svrs: 3 },
    });
  });
});

describe('loadNotifierState', () => {
  const load = (content: unknown) => {
    const path = join(mkdtempSync(join(tmpdir(), 'notifier-')), 'notifier-state.json');
    writeFileSync(path, JSON.stringify(content));
    return loadNotifierState(path);
  };

  it('lê o arquivo de antes dos avisos por fonte', () => {
    const state = { lastDigestDate: '2026-12-22', brazilProbeAlertedAt: at(0) };
    expect(load(state)).toEqual(state);
  });

  it('guarda quando cada fonte foi avisada e descarta o que não é data', () => {
    expect(
      load({ lastDigestDate: null, sourceDegradedAlertedAt: { svrs: at(0), sefapr: 3 } })
    ).toEqual({ lastDigestDate: null, sourceDegradedAlertedAt: { svrs: at(0) } });
  });

  it('guarda há quantas coletas cada fonte está degradada', () => {
    expect(
      load({ lastDigestDate: null, sourceDegradedRounds: { availability: 4, svrs: 'x' } })
    ).toEqual({ lastDigestDate: null, sourceDegradedRounds: { availability: 4 } });
  });

  it('ausente, nada foi avisado', () => {
    expect(loadNotifierState('/nao/existe.json')).toEqual({ lastDigestDate: null });
  });
});
