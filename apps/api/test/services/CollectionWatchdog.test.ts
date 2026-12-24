import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentValue, NotificationEventDTO } from '@monitor-sefaz/contracts';
import { Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';
import { Scheduler } from '../../src/scheduler/Scheduler.js';
import type { StatusSource } from '../../src/sources/StatusSource.js';
import type { StatusStore } from '../../src/store/StatusStore.js';

const MIN = 60_000;
const START = Date.parse('2026-12-23T10:00:00.000Z');
const HOOK = 'https://hook.example/segredo';

/** O Scheduler de verdade, com relógio falso, uma fonte que se liga e desliga e um webhook. */
function setup(options: { environments?: EnvironmentValue[]; env?: Record<string, string> } = {}) {
  const state = { now: START, sourceUp: false, storeUp: true, hookUp: true, discordUp: true };
  const events: NotificationEventDTO[] = [];
  const discord: string[] = [];
  const errors: string[] = [];
  const attempts = vi.fn();
  const source: StatusSource = {
    name: 'fake',
    expectedServices: (env) => (env === 'production' ? 1 : 0),
    collect: async (env) =>
      state.sourceUp && env === 'production'
        ? [
            { id: 'NFe:SP', state: 'OPERATIONAL' } as Awaited<
              ReturnType<StatusSource['collect']>
            >[number],
          ]
        : [],
  };
  const store = {
    getSnapshot: async () => [],
    saveSnapshot: async () => {
      if (!state.storeUp) throw new Error('Redis indisponível');
    },
    publishUpdates: async () => undefined,
    removeStale: async () => [],
  } as unknown as StatusStore;
  const notifier = new Notifier(
    parseNotifierConfig(
      { NOTIFY_WEBHOOK_URL: HOOK, ...options.env },
      {
        sleep: async () => {},
        fetchImpl: async (url, init) => {
          attempts();
          if (url.includes('discord')) {
            if (!state.discordUp) return { ok: false, status: 503 };
            const { embeds } = JSON.parse(String(init.body)) as { embeds: { title: string }[] };
            discord.push(...embeds.map((e) => e.title));
            return { ok: true, status: 204 };
          }
          if (!state.hookUp) return { ok: false, status: 404 };
          events.push(JSON.parse(String(init.body)) as NotificationEventDTO);
          return { ok: true, status: 204 };
        },
      }
    )
  );
  const scheduler = new Scheduler(
    source,
    store,
    { cronExpression: '*/5 * * * *', environments: options.environments ?? ['production'] },
    { info: () => {}, error: (message) => errors.push(message) },
    notifier,
    () => state.now
  );
  /** Roda o cron a cada 5 min por `minutes` minutos. */
  const run = async (minutes: number) => {
    for (let i = 0; i < minutes / 5; i++) {
      state.now += 5 * MIN;
      await scheduler.runAll();
    }
  };
  return { state, events, discord, errors, attempts, scheduler, run };
}

describe('CollectionWatchdog, pelo Scheduler', () => {
  it('sem nenhuma rodada desde o início, avisa aos 30 min e depois a cada 6 h', async () => {
    const { events, run } = setup();
    await run(25);
    expect(events).toEqual([]);
    await run(5);
    expect(events).toEqual([
      {
        type: 'COLLECTION_STALE',
        occurredAt: new Date(START + 30 * MIN).toISOString(),
        payload: { environment: 'production', minutesSince: 30 },
      },
    ]);
    await run(355);
    expect(events).toHaveLength(1);
    await run(5);
    expect(events).toHaveLength(2);
    expect(events[1]!.payload).toMatchObject({ minutesSince: 390 });
  });

  it('uma rodada gravada zera a contagem, e a parada seguinte avisa de novo', async () => {
    const { state, events, run } = setup();
    await run(30);
    state.sourceUp = true;
    await run(5);
    state.sourceUp = false;
    await run(25);
    expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_RECOVERED']);
    await run(5);
    expect(events).toHaveLength(3);
    expect(events[2]!.payload).toEqual({
      environment: 'production',
      minutesSince: 30,
      lastCollectionAt: new Date(START + 35 * MIN).toISOString(),
    });
  });

  it('quando a coleta volta, avisa uma vez, com o tempo que ela ficou parada', async () => {
    const { state, events, run } = setup();
    state.sourceUp = true;
    await run(5);
    state.sourceUp = false;
    await run(130);
    state.sourceUp = true;
    await run(60);
    expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_RECOVERED']);
    expect(events[1]).toEqual({
      type: 'COLLECTION_RECOVERED',
      occurredAt: new Date(START + 140 * MIN).toISOString(),
      payload: {
        environment: 'production',
        minutes: 135,
        lastCollectionAt: new Date(START + 5 * MIN).toISOString(),
      },
    });
  });

  it('parada que ninguém soube não gera aviso de volta', async () => {
    const { state, events, run } = setup();
    state.hookUp = false;
    await run(40);
    state.sourceUp = true;
    await run(5);
    state.hookUp = true;
    await run(60);
    expect(events).toEqual([]);
  });

  it('a volta que nenhum canal recebeu é tentada de novo, com a hora em que aconteceu', async () => {
    const { state, events, errors, run } = setup();
    await run(30);
    state.sourceUp = true;
    state.hookUp = false;
    await run(10);
    expect(errors.join('\n')).toContain('Aviso da volta da coleta não entregue: webhook: HTTP 404');
    state.hookUp = true;
    await run(30);
    expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_RECOVERED']);
    expect(events[1]!.occurredAt).toBe(new Date(START + 35 * MIN).toISOString());
    expect(events[1]!.payload).toMatchObject({ minutes: 35 });
  });

  it('se ela para de novo antes de a volta ser entregue, não diz que voltou', async () => {
    const { state, events, run } = setup();
    await run(30);
    state.sourceUp = true;
    state.hookUp = false;
    await run(5);
    state.sourceUp = false;
    await run(30);
    state.hookUp = true;
    await run(5);
    expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_STALE']);
  });

  it('coleta boa que o Redis não grava também conta como parada', async () => {
    const { state, events, run } = setup();
    state.sourceUp = true;
    state.storeUp = false;
    await run(30);
    expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE']);
  });

  it('se nenhum canal entregou, tenta de novo na rodada seguinte, sem repetir depois', async () => {
    const { state, events, errors, run } = setup();
    state.hookUp = false;
    await run(35);
    expect(events).toEqual([]);
    expect(errors.join('\n')).toContain('Aviso de coleta parada não entregue: webhook: HTTP 404');
    expect(errors.join('\n')).not.toContain(HOOK);
    state.hookUp = true;
    await run(60);
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ minutesSince: 40 });
  });

  describe('com um canal que falha e outro que recebe', () => {
    const env = { NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.example/h' };

    it('o que falhou recebe na rodada seguinte, e o outro não recebe em dobro', async () => {
      const { state, events, discord, run } = setup({ env });
      state.discordUp = false;
      await run(35);
      state.discordUp = true;
      await run(60);
      expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE']);
      expect(discord).toHaveLength(1);

      state.discordUp = false;
      state.sourceUp = true;
      await run(5);
      state.discordUp = true;
      await run(60);
      expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_RECOVERED']);
      expect(discord).toHaveLength(2);
    });

    it('não diz que a coleta está parada depois que ela voltou', async () => {
      const { state, events, discord, run } = setup({ env });
      state.discordUp = false;
      await run(30);
      state.discordUp = true;
      state.sourceUp = true;
      await run(60);
      expect(events.map((e) => e.type)).toEqual(['COLLECTION_STALE', 'COLLECTION_RECOVERED']);
      expect(discord).toHaveLength(1);
      expect(discord[0]).toContain('Coleta normalizada');
    });
  });

  it('com a rodada presa na fonte, o cron que a pula também avisa, uma vez só', async () => {
    const { state, events, scheduler, run } = setup();
    let release = (): void => {};
    vi.spyOn(scheduler, 'runOnce').mockReturnValueOnce(
      new Promise<void>((resolve) => (release = resolve))
    );
    const stuck = scheduler.runAll();
    await run(40);
    expect(events).toHaveLength(1);
    state.now += MIN;
    release();
    await stuck;
    expect(events).toHaveLength(1);
  });

  it('ambiente que a fonte não atende não é coleta parada', async () => {
    const { state, events, run } = setup({ environments: ['production', 'homologation'] });
    state.sourceUp = true;
    await run(60);
    expect(events).toEqual([]);
  });

  it('com NOTIFY_EVENTS sem o COLLECTION_STALE, nada sai', async () => {
    const { attempts, run } = setup({ env: { NOTIFY_EVENTS: 'SERVICE_DOWN' } });
    await run(60);
    expect(attempts).not.toHaveBeenCalled();
  });
});
