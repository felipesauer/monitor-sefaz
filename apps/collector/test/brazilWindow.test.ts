import { describe, expect, it } from 'vitest';
import {
  brazilBuckets,
  brazilHistory,
  brazilHourMedian,
  emptyBrazilWindow,
  parseBrazilWindow,
  recordBrazilProbe,
} from '../src/brazilWindow.js';
import type { BrazilProbeReport } from '../src/brazilLatency.js';

function report(at: string, hosts: Record<string, number | null>, method = 'tls-hello-v1') {
  const r: BrazilProbeReport & { method: string } = {
    measuredAt: at,
    colo: 'GRU',
    country: 'BR',
    method,
    hosts: Object.fromEntries(
      Object.entries(hosts).map(([h, ms]) => [
        h,
        ms === null
          ? { firstByteMs: null, outcome: 'timeout' }
          : { firstByteMs: ms, outcome: 'ok' },
      ])
    ),
  };
  return r;
}

const t = (min: number) => new Date(Date.UTC(2026, 11, 15, 12, 0) + min * 60_000).toISOString();

describe('recordBrazilProbe', () => {
  it('alinha um valor por rodada e guarda null para quem não respondeu', () => {
    let w = emptyBrazilWindow();
    w = recordBrazilProbe(w, report(t(0), { a: 40, b: null }));
    w = recordBrazilProbe(w, report(t(5), { a: 42.4, b: 30, c: 10 }));
    expect(w.times).toEqual([t(0), t(5)]);
    expect(w.hosts).toEqual({ a: [40, 42], b: [null, 30], c: [null, 10] });
  });

  it('não repete a mesma rodada e descarta o que passou de 24 h', () => {
    let w = recordBrazilProbe(emptyBrazilWindow(), report(t(0), { a: 40 }));
    w = recordBrazilProbe(w, report(t(0), { a: 99 }));
    expect(w.hosts.a).toEqual([40]);
    w = recordBrazilProbe(w, report(t(24 * 60 + 5), { a: 50 }));
    expect(w.times).toEqual([t(24 * 60 + 5)]);
    expect(w.hosts.a).toEqual([50]);
  });

  it('um host que só tem null sai da janela', () => {
    const w = recordBrazilProbe(emptyBrazilWindow(), report(t(0), { a: null }));
    expect(w.hosts).toEqual({});
  });

  it('método novo do Worker recomeça a janela', () => {
    const w = recordBrazilProbe(
      recordBrazilProbe(emptyBrazilWindow(), report(t(0), { a: 40 })),
      report(t(5), { a: 20 }, 'outro-v2')
    );
    expect(w.method).toBe('outro-v2');
    expect(w.hosts.a).toEqual([20]);
  });
});

describe('parseBrazilWindow', () => {
  it('recomeça com arquivo de outro método ou fora do formato', () => {
    expect(parseBrazilWindow(null).times).toEqual([]);
    expect(parseBrazilWindow({ v: 1, method: 'x', times: [], hosts: {} }).method).toBe(
      'tls-hello-v1'
    );
    expect(
      parseBrazilWindow({ v: 1, method: 'tls-hello-v1', times: ['ontem'], hosts: {} }).times
    ).toEqual([]);
  });

  it('descarta hosts com tamanho errado e valores inválidos', () => {
    const w = parseBrazilWindow({
      v: 1,
      method: 'tls-hello-v1',
      times: [t(0), t(5)],
      hosts: { a: [1, 'x'], b: [1] },
    });
    expect(w.hosts).toEqual({ a: [1, null] });
  });
});

describe('brazilHourMedian', () => {
  it('olha só a última hora e ignora os null', () => {
    let w = emptyBrazilWindow();
    w = recordBrazilProbe(w, report(t(0), { a: 900 }));
    for (const [min, ms] of [
      [61, 40],
      [70, null],
      [80, 60],
      [90, 50],
    ] as const) {
      w = recordBrazilProbe(w, report(t(min), { a: ms }));
    }
    expect(brazilHourMedian(w, 'a', t(90))).toBe(50);
    expect(brazilHourMedian(w, 'zz', t(90))).toBeNull();
  });
});

describe('brazilBuckets', () => {
  it('agrupa em intervalos de 15 min terminando no de agora', () => {
    let w = emptyBrazilWindow();
    w = recordBrazilProbe(w, report(t(0), { a: 10 }));
    w = recordBrazilProbe(w, report(t(5), { a: 30 }));
    w = recordBrazilProbe(w, report(t(20), { a: 50 }));
    const b = brazilBuckets(w, t(20));
    expect(b.stepMinutes).toBe(15);
    expect(b.hosts.a).toHaveLength(96);
    expect(b.hosts.a!.slice(-2)).toEqual([20, 50]);
    expect(Date.parse(b.start)).toBe(Date.parse(t(15)) - 95 * 15 * 60_000);
  });
});

describe('brazilHistory', () => {
  it('uma série por servidor e o índice de cada serviço', () => {
    const h = brazilHistory(
      { start: t(0), stepMinutes: 15, hosts: { svrs: [1, 2], sp: [3, null] } },
      ['NFe:AC', 'NFe:SP', 'NFe:RS', 'BPe:MS'],
      (id) => ({ 'NFe:AC': 'svrs', 'NFe:RS': 'svrs', 'NFe:SP': 'sp', 'BPe:MS': 'ms' })[id] ?? null
    );
    expect(h).toEqual({
      start: t(0),
      stepMinutes: 15,
      series: [
        [1, 2],
        [3, null],
      ],
      index: { 'NFe:AC': 0, 'NFe:SP': 1, 'NFe:RS': 0 },
    });
  });
});
