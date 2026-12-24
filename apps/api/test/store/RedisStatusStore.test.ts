import { describe, it, expect, beforeEach, vi } from 'vitest';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

function makeService(overrides: Partial<ServiceStatusDTO> = {}): ServiceStatusDTO {
  return {
    id: 'NFe:SP',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state: 'OPERATIONAL',
    cStat: 107,
    xMotivo: 'Servico em Operacao',
    latencyMs: 120,
    error: null,
    checkedAt: '2026-06-02T11:00:00.000Z',
    ...overrides,
  };
}

describe('RedisStatusStore', () => {
  let redis: Redis;

  beforeEach(() => {
    redis = new RedisMock() as unknown as Redis;
  });

  it('salva e lê o snapshot atual', async () => {
    const store = new RedisStatusStore(redis, () => 1_000_000);
    await store.saveSnapshot('production', [
      makeService(),
      makeService({ id: 'NFe:MG', uf: 'MG' }),
    ]);

    const snapshot = await store.getSnapshot('production');
    expect(snapshot).toHaveLength(2);
    expect(await store.getService('production', 'NFe:SP')).toMatchObject({ uf: 'SP' });
  });

  it('acumula histórico e poda pontos fora da janela de retenção', async () => {
    let now = 0;
    const retention = 1000; // 1s de janela
    const store = new RedisStatusStore(redis, () => now, retention);

    now = 0;
    await store.saveSnapshot('production', [makeService({ state: 'DOWN' })]);
    now = 500;
    await store.saveSnapshot('production', [makeService({ state: 'OPERATIONAL' })]);
    now = 2000; // ponto t=0 já saiu da janela (cutoff = 1000)
    await store.saveSnapshot('production', [makeService({ state: 'SLOWDOWN' })]);

    const history = await store.getHistory('production', 'NFe:SP', '6h');
    const states = history.map((p) => p.state);
    expect(states).not.toContain('DOWN'); // podado
    expect(states).toContain('OPERATIONAL');
    expect(states).toContain('SLOWDOWN');
  });

  it('guarda a hora da última rodada, que sobrevive a um reinício', async () => {
    await redis.flushall();
    const store = new RedisStatusStore(redis, () => 1_000_000);
    expect(await store.getLastRoundAt('production')).toBeNull();
    await store.saveSnapshot('production', [makeService()]);
    const restarted = new RedisStatusStore(redis, () => 9_000_000);
    expect(await restarted.getLastRoundAt('production')).toBe(1_000_000);
    expect(await restarted.getLastRoundAt('homologation')).toBeNull();
  });

  it('num snapshot gravado por uma versão anterior, usa a leitura mais recente', async () => {
    const store = new RedisStatusStore(redis);
    await store.saveSnapshot('production', [
      makeService(),
      makeService({ id: 'NFe:MG', checkedAt: '2026-06-02T11:05:00.000Z' }),
    ]);
    await redis.del('round:production');
    expect(await store.getLastRoundAt('production')).toBe(Date.parse('2026-06-02T11:05:00.000Z'));
  });

  it('tira do snapshot só os serviços sem leitura desde o limite', async () => {
    await redis.flushall();
    const store = new RedisStatusStore(redis);
    const limit = Date.parse('2026-06-02T11:00:00.000Z');
    await store.saveSnapshot('production', [
      makeService(),
      makeService({ id: 'NF3e:MT', checkedAt: '2026-06-02T10:59:59.000Z' }),
    ]);
    expect(await store.removeStale('production', limit)).toEqual(['NF3e:MT']);
    expect((await store.getSnapshot('production')).map((s) => s.id)).toEqual(['NFe:SP']);
    expect(await store.removeStale('production', limit)).toEqual([]);
  });

  it('lê a série guardada de todo serviço do ambiente, também a de quem saiu do snapshot', async () => {
    await redis.flushall();
    const store = new RedisStatusStore(redis, () => 1_000_000);
    await store.saveSnapshot('production', [makeService(), makeService({ id: 'NFe:MG' })]);
    await store.saveSnapshot('homologation', [makeService({ id: 'NFe:RS' })]);
    await store.removeStale('production', Infinity);
    expect(await store.getSnapshot('production')).toEqual([]);
    const history = await store.getStoredHistory('production');
    expect(Object.keys(history).sort()).toEqual(['NFe:MG', 'NFe:SP']);
    expect(history['NFe:SP']).toEqual(await store.getHistory('production', 'NFe:SP', '72h'));
  });

  it('acusa o erro que o Redis devolve dentro da transação', async () => {
    const store = new RedisStatusStore(redis);
    const transaction = redis.multi();
    vi.spyOn(transaction, 'exec').mockResolvedValue([
      [null, 1],
      [new Error('OOM command not allowed'), null],
    ]);
    vi.spyOn(redis, 'multi').mockReturnValue(transaction);
    await expect(store.saveSnapshot('production', [makeService()])).rejects.toThrow(
      'Redis indisponível: OOM command not allowed'
    );
  });

  it('com a transação recusada, diz o motivo e não só que ela foi descartada', async () => {
    const store = new RedisStatusStore(redis);
    const aborted = Object.assign(new Error('EXECABORT Transaction discarded'), {
      previousErrors: [new Error('OOM command not allowed')],
    });
    const transaction = redis.multi();
    vi.spyOn(transaction, 'exec').mockRejectedValue(aborted);
    vi.spyOn(redis, 'multi').mockReturnValue(transaction);
    Object.assign(redis, { status: 'ready' });
    await expect(store.saveSnapshot('production', [makeService()])).rejects.toThrow(
      'Redis indisponível: OOM command not allowed'
    );
  });

  it('não falha ao salvar snapshot vazio', async () => {
    const store = new RedisStatusStore(redis);
    await expect(store.saveSnapshot('production', [])).resolves.toBeUndefined();
  });
});
