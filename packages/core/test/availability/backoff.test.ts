import { describe, it, expect } from 'vitest';
import { backoffMs, withAttempts } from '../../src/domain/retry.js';

describe('backoffMs', () => {
  it('é linear na tentativa (base 500ms × attempt) sem jitter', () => {
    const noJitter = () => 0.5; // 0.8 + 0.5*0.4 = 1.0 → sem desvio
    expect(backoffMs(1, noJitter)).toBe(500);
    expect(backoffMs(2, noJitter)).toBe(1000);
    expect(backoffMs(3, noJitter)).toBe(1500);
  });

  it('aplica jitter de ±20% nos extremos de random', () => {
    expect(backoffMs(1, () => 0)).toBe(400); // 500 * 0.8
    expect(backoffMs(1, () => 0.999999)).toBe(600); // 500 * ~1.2
  });

  it('é determinístico com random injetado', () => {
    const r = () => 0.25;
    expect(backoffMs(2, r)).toBe(backoffMs(2, r));
  });
});

describe('withAttempts', () => {
  const failing = (failures: number) => {
    let calls = 0;
    return async () => {
      calls += 1;
      if (calls <= failures) throw new Error(`falha ${calls}`);
      return calls;
    };
  };

  it('repete depois de uma falha, com uma pausa entre as tentativas', async () => {
    const slept: number[] = [];
    const sleep = async (ms: number) => void slept.push(ms);
    expect(await withAttempts(failing(1), 2, sleep)).toBe(2);
    expect(slept).toHaveLength(1);
    expect(await withAttempts(failing(0), 2, sleep)).toBe(1);
    expect(slept).toHaveLength(1);
  });

  it('com as tentativas gastas, lança o último erro', async () => {
    await expect(withAttempts(failing(5), 2, async () => {})).rejects.toThrow('falha 2');
  });
});
