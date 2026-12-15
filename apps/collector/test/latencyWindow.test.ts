import { describe, expect, it } from 'vitest';
import {
  emptyLatencyWindow,
  LATENCY_METHOD,
  medianLatencies,
  parseLatencyWindow,
  recordLatencies,
} from '../src/latencyWindow.js';

const at = (min: number) => new Date(Date.UTC(2026, 11, 15, 12, min)).toISOString();

describe('recordLatencies', () => {
  it('acumula as medições e descarta as de mais de uma hora', () => {
    let file = emptyLatencyWindow();
    file = recordLatencies(file, new Map([['a:443', 100]]), at(0));
    file = recordLatencies(
      file,
      new Map([
        ['a:443', 300],
        ['b:443', 50],
      ]),
      at(30)
    );
    file = recordLatencies(file, new Map([['a:443', 200]]), at(61));
    expect(file.hosts['a:443']!.map((s) => s.ms)).toEqual([300, 200]);
    expect(file.hosts['b:443']!.map((s) => s.ms)).toEqual([50]);
    expect(file.updatedAt).toBe(at(61));
  });

  it('remove o host sem medições na janela', () => {
    let file = recordLatencies(emptyLatencyWindow(), new Map([['a:443', 100]]), at(0));
    file = recordLatencies(file, new Map(), at(90));
    expect(file.hosts).toEqual({});
  });
});

describe('medianLatencies', () => {
  it('usa a mediana, que ignora um pico isolado', () => {
    let file = emptyLatencyWindow();
    for (const [i, ms] of [110, 120, 2500, 115].entries()) {
      file = recordLatencies(file, new Map([['a:443', ms]]), at(i * 5));
    }
    file = recordLatencies(file, new Map([['b:443', 90]]), at(20));
    expect(medianLatencies(file)).toEqual(
      new Map([
        ['a:443', 118],
        ['b:443', 90],
      ])
    );
  });
});

describe('parseLatencyWindow', () => {
  it('descarta o que não está no formato', () => {
    expect(parseLatencyWindow(null)).toEqual(emptyLatencyWindow());
    expect(parseLatencyWindow({ foo: 1 })).toEqual(emptyLatencyWindow());
    const parsed = parseLatencyWindow({
      method: LATENCY_METHOD,
      updatedAt: at(0),
      hosts: {
        'a:443': [
          { t: at(0), ms: 10 },
          { t: at(1), ms: -5 },
          { t: 3, ms: 1 },
        ],
        'b:443': 'x',
      },
    });
    expect(parsed.hosts).toEqual({ 'a:443': [{ t: at(0), ms: 10 }] });
  });

  it('recomeça a janela quando as amostras são de outro método', () => {
    const old = { updatedAt: at(0), hosts: { 'a:443': [{ t: at(0), ms: 9000 }] } };
    expect(parseLatencyWindow(old)).toEqual(emptyLatencyWindow());
    expect(parseLatencyWindow({ ...old, method: 'outro' })).toEqual(emptyLatencyWindow());
  });
});
