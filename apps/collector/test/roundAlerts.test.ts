import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationEventDTO, SourceHealthDTO } from '@monitor-sefaz/contracts';
import { Notifier, type Channel } from '@monitor-sefaz/notifier';
import { brazilProbeRecoveredEvent, brazilProbeStaleEvent } from '../src/brazilLatency.js';
import { loadNotifierState, notifyWithPending, saveNotifierState } from '../src/notifierState.js';
import { sendRoundAlerts } from '../src/roundAlerts.js';
import { planSourceAlerts, SOURCE_CONFIRM_ROUNDS } from '../src/sourceAlerts.js';

const START = Date.parse('2026-12-23T12:00:00.000Z');
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const svrs = (degraded: boolean): SourceHealthDTO => ({
  source: 'svrs',
  official: true,
  collected: degraded ? 10 : 100,
  expected: 100,
  coverage: degraded ? 0.1 : 1,
  degraded,
});

/** A `svrs` a uma coleta de completar a meia hora que o aviso espera. */
const almostConfirmed = {
  lastDigestDate: null,
  sourceDegradedRounds: { svrs: SOURCE_CONFIRM_ROUNDS - 1 },
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** Dois canais, `a` e `b`, e coletas seguidas que só dividem o arquivo de estado. */
function setup() {
  const path = join(mkdtempSync(join(tmpdir(), 'round-')), 'notifier-state.json');
  const failing = new Set<string>();
  const delivered: string[] = [];
  const channel = (name: string): Channel => ({
    name,
    send: async (event) => {
      if (failing.has(name)) throw new Error('fora do ar');
      delivered.push(`${name} ${event.type}`);
    },
  });
  const notifier = new Notifier({
    channels: [channel('a'), channel('b')],
    eventFilter: null,
    ufFilter: null,
  });
  /** Uma coleta, montada como a do collect.ts; devolve o que chegou nela. */
  const round = async (
    minutes: number,
    { digest = false, probeStopped = false, probeBack = false, sources = [] as SourceHealthDTO[] }
  ) => {
    delivered.length = 0;
    const now = at(minutes);
    const { state } = await notifyWithPending(
      notifier,
      path,
      [],
      () => undefined,
      Date.parse(now),
      () => {}
    );
    const digestEvent: NotificationEventDTO = {
      type: 'DAILY_DIGEST',
      occurredAt: now,
      payload: {},
    };
    const next = await sendRoundAlerts(
      (events) => notifier.notify(events),
      {
        digest: digest && state.lastDigestDate !== now.slice(0, 10) ? digestEvent : null,
        brazilProbe: probeStopped
          ? brazilProbeStaleEvent(at(-60), now, state.brazilProbeAlertedAt, 'HTTP 500')
          : probeBack
            ? brazilProbeRecoveredEvent(at(-60), now, state.brazilProbeAlertedAt)
            : null,
        sources: planSourceAlerts(
          sources,
          state.sourceDegradedAlertedAt ?? {},
          state.sourceDegradedRounds ?? {},
          now
        ),
      },
      state,
      now
    );
    if (next !== state) saveNotifierState(path, next);
    return [...delivered];
  };
  return { path, failing, round };
}

const cases = [
  { type: 'DAILY_DIGEST', input: { digest: true } },
  { type: 'BRAZIL_PROBE_STALE', input: { probeStopped: true } },
  { type: 'BRAZIL_PROBE_RECOVERED', input: { probeBack: true }, then: {} },
  { type: 'SOURCE_DEGRADED', input: { sources: [svrs(true)] } },
  { type: 'SOURCE_RECOVERED', input: { sources: [svrs(false)] } },
];

describe('sendRoundAlerts', () => {
  describe.each(cases)('$type', ({ type, input, then = input }) => {
    const start = () => {
      const t = setup();
      if (type === 'SOURCE_RECOVERED') {
        saveNotifierState(t.path, {
          lastDigestDate: null,
          sourceDegradedAlertedAt: { svrs: at(-30) },
        });
      }
      if (type === 'BRAZIL_PROBE_RECOVERED') {
        saveNotifierState(t.path, { lastDigestDate: null, brazilProbeAlertedAt: at(-30) });
      }
      if (type === 'SOURCE_DEGRADED') saveNotifierState(t.path, almostConfirmed);
      return t;
    };

    it('chega ao canal que falhou na coleta seguinte, uma vez só', async () => {
      const t = start();
      t.failing.add('b');
      expect(await t.round(0, input)).toEqual([`a ${type}`]);
      t.failing.clear();
      expect(await t.round(5, then)).toEqual([`b ${type}`]);
      expect(await t.round(10, then)).toEqual([]);
      expect(loadNotifierState(t.path).pending).toBeUndefined();
    });

    it('sem chegar a nenhum canal, vai aos dois na coleta seguinte, sem dobrar', async () => {
      const t = start();
      t.failing.add('a').add('b');
      expect(await t.round(0, input)).toEqual([]);
      t.failing.clear();
      expect((await t.round(5, then)).sort()).toEqual([`a ${type}`, `b ${type}`]);
      expect(await t.round(10, then)).toEqual([]);
    });
  });

  it('guarda o que falhou junto com o que a coleta já tinha pendente', async () => {
    const t = setup();
    saveNotifierState(t.path, almostConfirmed);
    t.failing.add('b');
    await t.round(0, { probeStopped: true, sources: [svrs(true)] });
    await t.round(5, { digest: true, sources: [svrs(true)] });
    const { pending, sourceDegradedRounds } = loadNotifierState(t.path);
    expect(sourceDegradedRounds).toEqual({ svrs: SOURCE_CONFIRM_ROUNDS + 1 });
    expect(pending?.map((p) => [p.event.type, p.channels])).toEqual([
      ['BRAZIL_PROBE_STALE', ['b']],
      ['SOURCE_DEGRADED', ['b']],
      ['DAILY_DIGEST', ['b']],
    ]);
  });

  it('o resumo que nenhum canal quer conta como feito, sem aviso de falha', async () => {
    const digest: NotificationEventDTO = { type: 'DAILY_DIGEST', occurredAt: at(0), payload: {} };
    const alerts = { digest, brazilProbe: null, sources: planSourceAlerts([], {}, {}, at(0)) };
    const state = { lastDigestDate: null };
    const next = await sendRoundAlerts(async () => ({ sent: 0, failed: 0 }), alerts, state, at(0));
    expect(next.lastDigestDate).toBe('2026-12-23');
    expect(console.warn).not.toHaveBeenCalled();
    const failed = await sendRoundAlerts(
      async () => ({ sent: 0, failed: 1 }),
      alerts,
      state,
      at(0)
    );
    expect(failed.lastDigestDate).toBeNull();
  });

  it('sem nada a enviar, devolve o mesmo estado', async () => {
    const state = { lastDigestDate: null };
    const none = {
      digest: null,
      brazilProbe: null,
      sources: { events: [], recovered: [], rounds: {} },
    };
    const notify = vi.fn();
    expect(await sendRoundAlerts(notify, none, state, at(0))).toBe(state);
    expect(notify).not.toHaveBeenCalled();
  });
});
