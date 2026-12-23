import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationEventDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { Notifier, PENDING_MAX_AGE_MS, type Channel } from '@monitor-sefaz/notifier';
import { Scheduler } from '../../src/scheduler/Scheduler.js';
import { shutdown } from '../../src/shutdown.js';
import { RedisPendingNoticesStore } from '../../src/store/PendingNoticesStore.js';
import { RedisStatusStore } from '../../src/store/RedisStatusStore.js';

const MIN = 60_000;
type State = ServiceStatusDTO['state'];

describe('reinício durante o envio dos avisos', () => {
  let redis: Redis;
  let now: number;
  let lines: string[];
  /** O que cada canal recebeu, somando todas as vidas da API. */
  let received: string[];
  /** Canais que não respondem: o envio fica no meio, como na hora em que o contêiner morre. */
  let hanging: Set<string>;
  let state: State;

  beforeEach(async () => {
    redis = new RedisMock() as unknown as Redis;
    await redis.flushall();
    now = Date.now();
    lines = [];
    received = [];
    hanging = new Set();
    state = 'OPERATIONAL';
  });

  const channel = (name: string): Channel => ({
    name,
    send: async (event: NotificationEventDTO) => {
      if (hanging.has(name)) await new Promise(() => {});
      received.push(`${name} ${event.type}`);
    },
  });

  /** Uma vida da API sobre o mesmo Redis: a memória é nova, e o que ele guarda continua. */
  function boot(overrides: { collect?: () => Promise<void>; client?: Redis } = {}) {
    const client = overrides.client ?? redis;
    const log = (line: string) => void lines.push(line);
    const store = new RedisStatusStore(client, () => now);
    const scheduler = new Scheduler(
      {
        name: 'fake',
        expectedServices: () => 1,
        collect: async () => {
          const read = state;
          await overrides.collect?.();
          return [
            {
              id: 'NFe:MT',
              document: 'NFe',
              uf: 'MT',
              state: read,
              cStat: null,
              latencyMs: 1,
              checkedAt: new Date(now).toISOString(),
            } as ServiceStatusDTO,
          ];
        },
      },
      store,
      { cronExpression: '*/5 * * * *', environments: ['production'] },
      { info: log, error: log },
      new Notifier({ channels: [channel('discord'), channel('slack')], eventFilter: null }),
      () => now,
      undefined,
      new RedisPendingNoticesStore(client)
    );
    const round = async () => {
      now += 5 * MIN;
      await scheduler.runAll();
    };
    return { scheduler, store, round };
  }

  /** Roda até a queda com o `discord` preso no envio e abandona essa vida da API. */
  async function dieWhileSending() {
    const first = boot();
    await first.round();
    state = 'DOWN';
    hanging.add('discord');
    void first.round();
    await vi.waitFor(() => expect(received).toEqual(['slack SERVICE_DOWN']));
    // O estado novo já está gravado: sem a cópia, a mudança não seria vista de novo.
    expect(await first.store.getService('production', 'NFe:MT')).toMatchObject({ state: 'DOWN' });
    hanging.clear();
  }

  it('o aviso pendente sai na primeira rodada, uma vez e só no canal que faltava', async () => {
    await dieWhileSending();
    const second = boot();
    await second.round();
    await second.round();
    expect(received).toEqual(['slack SERVICE_DOWN', 'discord SERVICE_DOWN']);

    await boot().round();
    expect(received).toHaveLength(2);
  });

  it('não sai se o serviço já voltou, e a volta é avisada', async () => {
    await dieWhileSending();
    state = 'OPERATIONAL';
    await boot().round();
    expect(received).toEqual([
      'slack SERVICE_DOWN',
      'discord SERVICE_RECOVERED',
      'slack SERVICE_RECOVERED',
    ]);
  });

  it('depois de 1 h não sai mais, e o Redis não o guarda além disso', async () => {
    await dieWhileSending();
    const ttl = await redis.pttl('notify:pending:production');
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(PENDING_MAX_AGE_MS);
    now += PENDING_MAX_AGE_MS;
    await boot().round();
    expect(received).toEqual(['slack SERVICE_DOWN']);
    expect(await redis.exists('notify:pending:production')).toBe(0);
  });

  it('se parou antes de gravar a rodada, o aviso não sai em dobro', async () => {
    const first = boot();
    await first.round();
    state = 'DOWN';
    vi.spyOn(first.store, 'saveSnapshot').mockReturnValue(new Promise(() => {}));
    void first.round();
    await vi.waitFor(async () => expect(await redis.exists('notify:pending:production')).toBe(1));
    await boot().round();
    expect(received).toEqual(['discord SERVICE_DOWN', 'slack SERVICE_DOWN']);
  });

  it('com o Redis recusando tudo, avisa pela memória e registra uma vez', async () => {
    const broken = new Proxy(redis, {
      get: (target, key) =>
        ['get', 'set', 'del', 'multi', 'hgetall'].includes(String(key))
          ? () => {
              throw new Error('sem conexão');
            }
          : Reflect.get(target, key),
    });
    const api = boot({ client: broken });
    await api.round();
    state = 'DOWN';
    await api.round();
    await api.round();
    expect(received).toEqual(['discord SERVICE_DOWN', 'slack SERVICE_DOWN']);
    expect(lines.filter((l) => l.startsWith('Avisos pendentes só na memória'))).toHaveLength(1);
  });

  it('com o Redis fora só na primeira rodada, o pendente sai na seguinte', async () => {
    await dieWhileSending();
    const second = boot();
    vi.spyOn(redis, 'get').mockRejectedValueOnce(new Error('sem conexão'));
    await second.round();
    expect(received).toEqual(['slack SERVICE_DOWN']);
    await second.round();
    expect(received).toEqual(['slack SERVICE_DOWN', 'discord SERVICE_DOWN']);
  });

  it('uma cópia ilegível não derruba a rodada', async () => {
    await redis.set('notify:pending:production', '[{"event":');
    const api = boot();
    await api.round();
    state = 'DOWN';
    await api.round();
    expect(received).toEqual(['discord SERVICE_DOWN', 'slack SERVICE_DOWN']);
  });

  describe('encerramento', () => {
    const stopWith = (scheduler: Scheduler, deadlineMs: number) =>
      new Promise<number>((exit) => {
        void shutdown({
          steps: [() => scheduler.stop()],
          exit,
          logError: (line) => void lines.push(line),
          deadlineMs,
        });
      });

    it('espera o envio em andamento, e nada fica pendente', async () => {
      let release = (): void => {};
      const api = boot();
      await api.round();
      state = 'DOWN';
      const saved = vi
        .spyOn(api.store, 'publishUpdates')
        .mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)));
      void api.round();
      await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
      setTimeout(release, 30);
      expect(await stopWith(api.scheduler, 2_000)).toBe(0);
      expect(received).toEqual(['discord SERVICE_DOWN', 'slack SERVICE_DOWN']);
      expect(await redis.exists('notify:pending:production')).toBe(0);
    });

    it('com o envio preso, sai no prazo', async () => {
      const api = boot();
      await api.round();
      state = 'DOWN';
      hanging.add('discord');
      void api.round();
      await vi.waitFor(() => expect(received).toHaveLength(1));
      expect(await stopWith(api.scheduler, 20)).toBe(1);
    });

    it('não espera a leitura da fonte, e a rodada abandonada não grava nem avisa', async () => {
      let release = (): void => {};
      const reading = new Promise<void>((resolve) => (release = resolve));
      await boot().round();
      const before = await redis.get('round:production');
      state = 'DOWN';
      const api = boot({ collect: () => reading });
      const running = api.round();
      expect(await stopWith(api.scheduler, 2_000)).toBe(0);
      release();
      await running;
      expect(received).toEqual([]);
      expect(await redis.get('round:production')).toBe(before);
    });
  });
});
