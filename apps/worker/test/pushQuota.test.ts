import { describe, expect, it } from 'vitest';
import { PUSH_DAILY_LIMITS, PushQuota } from '../src/pushQuota.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');

function quota() {
  const stored = new Map<string, unknown>();
  const storage = {
    get: async (key: string) => stored.get(key),
    put: async (key: string, value: unknown) => void stored.set(key, value),
  };
  const ctx = { storage } as unknown as DurableObjectState;
  return { quota: new PushQuota(ctx, {}), stored };
}

describe('PushQuota', () => {
  it('um cliente gasta só a parte dele, e os outros seguem cadastrando', async () => {
    const { quota: q } = quota();
    const { perBucket } = PUSH_DAILY_LIMITS.new;
    for (let i = 0; i < perBucket; i++) expect(await q.take('new', 1, NOW)).toBe(true);
    expect(await q.take('new', 1, NOW)).toBe(false);
    expect(await q.take('new', 2, NOW)).toBe(true);
    // Mudar a lista de UFs tem conta própria.
    expect(await q.take('change', 1, NOW)).toBe(true);
  });

  it('o total do dia tem teto, e a conta zera na virada do dia em UTC', async () => {
    const { quota: q } = quota();
    const { total } = PUSH_DAILY_LIMITS.new;
    let accepted = 0;
    for (let i = 0; i < total + 50; i++) if (await q.take('new', i, NOW)) accepted++;
    expect(accepted).toBe(total);
    expect(await q.take('new', 1, Date.parse('2026-12-24T00:00:00Z'))).toBe(true);
  });

  it('cadastros novos e mudanças deixam a folga da coleta na cota do KV', () => {
    const { new: created, change } = PUSH_DAILY_LIMITS;
    const collectionWrites = 290;
    expect(created.total + change.total + collectionWrites).toBeLessThanOrEqual(800);
  });

  it('guarda só o dia e as contagens', async () => {
    const { quota: q, stored } = quota();
    await q.take('new', 513, NOW);
    expect([...stored.values()]).toEqual([{ day: '2026-12-23', counts: { new: 1, 'new:513': 1 } }]);
  });
});
