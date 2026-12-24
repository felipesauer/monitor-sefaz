import { describe, it, expect, vi } from 'vitest';
import type {
  EnvironmentValue,
  NotificationEventDTO,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';
import { RESTORE_MAX_AGE_MS, Scheduler, STALE_SERVICE_MS } from '../../src/scheduler/Scheduler.js';
import { DailyDigest } from '../../src/services/DailyDigest.js';
import { SummaryService } from '../../src/services/SummaryService.js';
import type { StatusStore } from '../../src/store/StatusStore.js';
import type { StatusSource } from '../../src/sources/StatusSource.js';

function service(state: ServiceStatusDTO['state']): ServiceStatusDTO {
  return {
    id: 'NFe:SP',
    document: 'NFe' as ServiceStatusDTO['document'],
    uf: 'SP',
    authorizer: 'SP',
    environment: 'production',
    state,
    cStat: state === 'OPERATIONAL' ? 107 : 109,
    xMotivo: null,
    latencyMs: 10,
    error: null,
    checkedAt: '2026-06-02T11:00:00.000Z',
  };
}

function makeStore() {
  return {
    saveSnapshot: vi.fn(async () => undefined),
    getSnapshot: vi.fn(async () => []),
    getService: vi.fn(async () => null),
    getHistory: vi.fn(async () => []),
    removeStale: vi.fn(async () => []),
    publishUpdates: vi.fn(async () => undefined),
  } as unknown as StatusStore & {
    publishUpdates: ReturnType<typeof vi.fn>;
    saveSnapshot: ReturnType<typeof vi.fn>;
    removeStale: ReturnType<typeof vi.fn>;
  };
}

function makeSource(sequence: ServiceStatusDTO['state'][]): StatusSource {
  let call = 0;
  return {
    name: 'fake',
    expectedServices: () => 1,
    collect: vi.fn(async () => [service(sequence[Math.min(call++, sequence.length - 1)]!)]),
  };
}

/** Notificador ligado que só registra o que recebe. */
function fakeNotifier(notify: unknown): Notifier {
  return { enabled: true, notify, deliveriesFor: () => [] } as unknown as Notifier;
}

const logger = { info: () => {}, error: () => {} };
const opts = { cronExpression: '* * * * *', environments: ['production'] as EnvironmentValue[] };

describe('Scheduler', () => {
  it('persiste snapshot e não publica mudança na primeira rodada', async () => {
    const store = makeStore();
    const scheduler = new Scheduler(makeSource(['OPERATIONAL']), store, opts, logger);

    await scheduler.runOnce('production');

    expect(store.saveSnapshot).toHaveBeenCalledOnce();
    expect(store.publishUpdates).toHaveBeenCalledWith('production', []);
  });

  it('publica apenas serviços que mudaram de estado entre rodadas', async () => {
    const store = makeStore();
    const scheduler = new Scheduler(makeSource(['OPERATIONAL', 'DOWN']), store, opts, logger);

    await scheduler.runOnce('production'); // baseline OPERATIONAL
    await scheduler.runOnce('production'); // transição -> DOWN

    const lastCall = store.publishUpdates.mock.calls.at(-1);
    const changed = lastCall?.[1] as ServiceStatusDTO[];
    expect(changed).toHaveLength(1);
    expect(changed[0]?.state).toBe('DOWN');
  });

  it('não persiste nem reclama quando a fonte não atende o ambiente (homologação)', async () => {
    const store = makeStore();
    const error = vi.fn();
    const source: StatusSource = {
      name: 'empty',
      expectedServices: () => 0,
      collect: async () => [],
    };
    const scheduler = new Scheduler(source, store, opts, { info: () => {}, error });

    await scheduler.runOnce('homologation');
    expect(store.saveSnapshot).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'vazia'],
    [2, 'abaixo de 75%'],
  ])('com %i de 4 serviços (rodada %s), não grava e registra o erro', async (count) => {
    const store = makeStore();
    const error = vi.fn();
    const source: StatusSource = {
      name: 'fake',
      expectedServices: () => 4,
      collect: async () => Array.from({ length: count }, () => service('OPERATIONAL')),
    };
    const scheduler = new Scheduler(source, store, opts, { info: () => {}, error });

    await scheduler.runOnce('production');
    expect(store.saveSnapshot).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(
      `Rodada de production [fake] abaixo do piso: ${count} de 4 serviços (mínimo 3). Nada foi gravado.`
    );
  });

  it('tira do painel o serviço sem leitura há mais de uma hora, e diz qual', async () => {
    const store = makeStore();
    store.removeStale.mockResolvedValue(['NF3e:MT']);
    const error = vi.fn();
    const at = Date.parse('2026-12-23T12:00:00.000Z');
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL']),
      store,
      opts,
      { info: () => {}, error },
      undefined,
      () => at
    );
    await scheduler.runOnce('production');
    expect(store.removeStale).toHaveBeenCalledWith('production', at - STALE_SERVICE_MS);
    expect(error).toHaveBeenCalledWith('Sem leitura há mais de 1 h, fora do painel: NF3e:MT');
  });

  it('notifica os eventos de transição, mas não no baseline', async () => {
    const store = makeStore();
    const notify = vi.fn<Notifier['notify']>(async () => ({ sent: 1, failed: 0 }));
    const notifier = fakeNotifier(notify);
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL', 'DOWN']),
      store,
      opts,
      logger,
      notifier
    );

    await scheduler.runOnce('production'); // baseline: sem changed → não notifica
    expect(notify).not.toHaveBeenCalled();

    await scheduler.runOnce('production'); // OPERATIONAL → DOWN
    expect(notify).toHaveBeenCalledOnce();
    const events = notify.mock.calls[0]![0];
    expect(events.map((e) => e.type)).toEqual(['SERVICE_DOWN']);
  });

  it('põe no log o erro de configuração e o canal que falhou, sem a URL nem o token', async () => {
    const error = vi.fn();
    const notifier = new Notifier(
      parseNotifierConfig(
        {
          NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/SEGREDO',
          NOTIFY_TELEGRAM_BOT_TOKEN: 'SEGREDO',
          NOTIFY_EVENTS: 'service_down,SERVICE_UP',
        },
        { fetchImpl: async () => ({ ok: false, status: 404 }), sleep: async () => {} }
      )
    );
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL', 'DOWN']),
      makeStore(),
      { ...opts, environments: [] },
      { info: () => {}, error },
      notifier
    );

    scheduler.start();
    await scheduler.runOnce('production');
    await scheduler.runOnce('production');
    await scheduler.stop();

    const lines = error.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(3);
    expect(lines.join('\n')).toContain('falta NOTIFY_TELEGRAM_CHAT_ID');
    expect(lines.join('\n')).toContain('"SERVICE_UP"');
    expect(lines[2]).toBe('Notificações production: discord: HTTP 404 (1 aviso)');
    expect(lines.join('\n')).not.toContain('SEGREDO');
  });

  describe('aviso que não chegou a um canal', () => {
    /** Discord que falha enquanto `up` for falso, e um webhook que sempre recebe. */
    function setup(states: ServiceStatusDTO['state'][], digestHour: number | null = null) {
      const t = {
        up: false,
        at: Date.parse('2026-12-23T12:00:00.000Z'),
        delivered: [] as string[],
        lines: [] as string[],
      };
      const notifier = new Notifier(
        parseNotifierConfig(
          {
            NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.example/h',
            NOTIFY_WEBHOOK_URL: 'https://meu.example/hook',
          },
          {
            sleep: async () => {},
            fetchImpl: async (url, init) => {
              if (url.includes('discord') && !t.up) return { ok: false, status: 503 };
              const body = JSON.parse(init.body);
              t.delivered.push(
                body.embeds?.[0]?.title ? `discord ${body.embeds[0].title}` : body.type
              );
              return { ok: true, status: 200 };
            },
          }
        )
      );
      const log = (line: string) => void t.lines.push(line);
      const scheduler = new Scheduler(
        makeSource(states),
        makeStore(),
        opts,
        { info: log, error: log },
        notifier,
        () => t.at,
        new DailyDigest(
          digestHour,
          notifier,
          { getLastDate: async () => null, setLastDate: async () => {} },
          new SummaryService()
        )
      );
      const round = async (minutes = 5) => {
        t.at += minutes * 60_000;
        await scheduler.runOnce('production');
      };
      return { t, round };
    }

    it('sai na rodada seguinte, só no canal que falhou e uma vez', async () => {
      const { t, round } = setup(['OPERATIONAL', 'DOWN']);
      await round();
      await round(); // cai, com o Discord fora
      expect(t.delivered).toEqual(['SERVICE_DOWN']);
      t.up = true;
      await round();
      await round();
      expect(t.delivered).toEqual(['SERVICE_DOWN', 'discord 🔴 Serviço fora do ar']);
      expect(t.lines.join('\n')).toContain('0 eventos e 1 da rodada anterior, 1 ok, 0 falha');
    });

    it('o resumo do dia também sai depois, só no canal que falhou', async () => {
      const { t, round } = setup(['OPERATIONAL'], 12);
      await round();
      expect(t.delivered).toEqual(['DAILY_DIGEST']);
      t.up = true;
      await round();
      await round();
      expect(t.delivered).toHaveLength(2);
      expect(t.delivered[1]).toMatch(/^discord .*Resumo/);
    });

    it('é descartado com registro no log quando o serviço já voltou', async () => {
      const { t, round } = setup(['OPERATIONAL', 'DOWN', 'OPERATIONAL']);
      await round();
      await round();
      t.up = true;
      await round();
      expect(t.delivered).toEqual([
        'SERVICE_DOWN',
        'discord 🟢 Serviço normalizado',
        'SERVICE_RECOVERED',
      ]);
      expect(t.lines.join('\n')).toContain(
        'discord: aviso não entregue descartado, o serviço já mudou de estado (1)'
      );
    });

    it('é descartado depois de 1 h, mesmo com o serviço ainda fora', async () => {
      const { t, round } = setup(['OPERATIONAL', 'DOWN']);
      await round();
      await round();
      for (let i = 0; i < 12; i += 1) await round();
      t.up = true;
      await round();
      expect(t.delivered).toEqual(['SERVICE_DOWN']);
      expect(t.lines.join('\n')).toContain('tem mais de 1 h');
    });
  });

  it('avisa a queda mesmo sem conseguir gravar a rodada, uma vez só, e registra o erro', async () => {
    const store = makeStore();
    const notify = vi.fn(async (_events: NotificationEventDTO[]) => ({ sent: 1, failed: 0 }));
    const info = vi.fn();
    const error = vi.fn();
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL', 'DOWN']),
      store,
      opts,
      { info, error },
      fakeNotifier(notify)
    );

    await scheduler.runOnce('production');
    info.mockClear();
    store.saveSnapshot.mockRejectedValue(new Error('Redis indisponível: OOM'));
    await scheduler.runOnce('production'); // OPERATIONAL → DOWN
    await scheduler.runOnce('production'); // continua DOWN

    expect(notify.mock.calls.flatMap(([events]) => events.map((e) => e.type))).toEqual([
      'SERVICE_DOWN',
    ]);
    expect(error).toHaveBeenCalledWith(
      'Falha ao gravar a rodada de production: Redis indisponível: OOM'
    );
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining('Rodada production'));
  });

  it.each<[ServiceStatusDTO['state'][], string[]]>([
    [
      ['OPERATIONAL', 'DOWN', 'ERROR', 'OPERATIONAL'],
      ['SERVICE_DOWN', 'SERVICE_RECOVERED'],
    ],
    [['OPERATIONAL', 'DOWN', 'ERROR', 'DOWN'], ['SERVICE_DOWN']],
    [['OPERATIONAL', 'ERROR', 'ERROR', 'OPERATIONAL'], []],
    [['OPERATIONAL', 'ERROR', 'DOWN'], ['SERVICE_DOWN']],
    [['ERROR', 'DOWN'], ['SERVICE_DOWN']],
    [['ERROR', 'OPERATIONAL'], []],
  ])('na sequência %j, a falha de leitura não esconde nem inventa aviso', async (states, types) => {
    const store = makeStore();
    const notify = vi.fn(async (_events: NotificationEventDTO[]) => ({ sent: 1, failed: 0 }));
    const notifier = fakeNotifier(notify);
    const source = makeSource(states);
    // Um segundo serviço, sempre lido: a rodada sem nenhuma leitura não é gravada.
    const withOther: StatusSource = {
      ...source,
      collect: async (env) => [
        ...(await source.collect(env)),
        { ...service('OPERATIONAL'), id: 'NFe:MG', uf: 'MG' },
      ],
    };
    const scheduler = new Scheduler(withOther, store, opts, logger, notifier);
    for (let round = 0; round < states.length; round += 1) await scheduler.runOnce('production');

    expect(notify.mock.calls.flatMap(([events]) => events.map((e) => e.type))).toEqual(types);
    // O tempo real continua vendo toda mudança, inclusive a falha de leitura.
    const published = store.publishUpdates.mock.calls.flatMap(([, changed]) =>
      (changed as ServiceStatusDTO[]).map((s) => s.state)
    );
    expect(published).toEqual(states.filter((s, i) => i > 0 && s !== states[i - 1]));
  });

  it('não chama notify quando o Notifier está desabilitado', async () => {
    const store = makeStore();
    const notify = vi.fn(async () => ({ sent: 0, failed: 0 }));
    const notifier = { enabled: false, notify } as unknown as Notifier;
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL', 'DOWN']),
      store,
      opts,
      logger,
      notifier
    );

    await scheduler.runOnce('production');
    await scheduler.runOnce('production');
    expect(notify).not.toHaveBeenCalled();
  });

  it('confere o resumo diário ao fim da rodada, e a falha dele não derruba a seguinte', async () => {
    const store = makeStore();
    const sendIfDue = vi
      .fn()
      .mockRejectedValueOnce(new Error('Redis fora'))
      .mockResolvedValue(true);
    const at = Date.parse('2026-12-23T08:05:00.000Z');
    const scheduler = new Scheduler(
      makeSource(['OPERATIONAL']),
      store,
      opts,
      logger,
      undefined,
      () => at,
      { sendIfDue } as unknown as DailyDigest
    );

    await scheduler.runOnce('production');
    await scheduler.runOnce('production');
    expect(store.saveSnapshot).toHaveBeenCalledTimes(2);
    expect(sendIfDue).toHaveBeenLastCalledWith(
      'production',
      [service('OPERATIONAL')],
      new Date(at),
      expect.any(Function)
    );
  });

  it('com a fonte lenta, pula as rodadas do cron em vez de correr duas juntas', async () => {
    const releases: (() => void)[] = [];
    let running = 0;
    let most = 0;
    const source: StatusSource = {
      name: 'lenta',
      expectedServices: () => 1,
      collect: async () => {
        most = Math.max(most, ++running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running--;
        return [service('OPERATIONAL')];
      },
    };
    const info = vi.fn();
    const store = makeStore();
    const scheduler = new Scheduler(source, store, opts, { info, error: () => {} });

    const first = scheduler.runAll();
    await Promise.all([scheduler.runAll(), scheduler.runAll()]);
    expect(releases).toHaveLength(1);
    expect(info.mock.calls.filter(([m]) => m.startsWith('Rodada pulada'))).toHaveLength(2);

    releases[0]!();
    await first;
    const next = scheduler.runAll();
    expect(releases).toHaveLength(2);
    releases[1]!();
    await next;
    expect(most).toBe(1);
    expect(store.saveSnapshot).toHaveBeenCalledTimes(2);
  });

  describe('depois de um reinício', () => {
    const checkedAt = Date.parse(service('OPERATIONAL').checkedAt);

    function restart(
      before: ServiceStatusDTO['state'] | Error | null,
      after: ServiceStatusDTO['state'],
      ageMs = 60_000
    ) {
      const store = makeStore();
      store.getSnapshot = vi.fn(async () => {
        if (before instanceof Error) throw before;
        return before ? [service(before)] : [];
      });
      const notify = vi.fn(async (_events: NotificationEventDTO[]) => ({ sent: 1, failed: 0 }));
      const scheduler = new Scheduler(
        makeSource([after]),
        store,
        opts,
        logger,
        fakeNotifier(notify),
        () => checkedAt + ageMs
      );
      const types = () => notify.mock.calls.flatMap(([events]) => events.map((e) => e.type));
      return { store, scheduler, types };
    }

    it('avisa a queda que aconteceu com a API fora, uma vez só', async () => {
      const { store, scheduler, types } = restart('OPERATIONAL', 'DOWN');
      await scheduler.runOnce('production');
      await scheduler.runOnce('production');

      expect(types()).toEqual(['SERVICE_DOWN']);
      expect(store.getSnapshot).toHaveBeenCalledOnce();
    });

    it('avisa a volta que aconteceu com a API fora', async () => {
      const { scheduler, types } = restart('DOWN', 'OPERATIONAL');
      await scheduler.runOnce('production');
      expect(types()).toEqual(['SERVICE_RECOVERED']);
    });

    it('não repete o aviso de um serviço que já estava fora', async () => {
      const { scheduler, types } = restart('DOWN', 'DOWN');
      await scheduler.runOnce('production');
      expect(types()).toEqual([]);
    });

    it('parou numa falha de leitura: compara com o último estado lido do histórico', async () => {
      const { store, scheduler, types } = restart('ERROR', 'OPERATIONAL');
      store.getHistory = vi.fn(async () =>
        (['OPERATIONAL', 'DOWN', 'ERROR', 'ERROR'] as const).map((state) => ({
          timestamp: service(state).checkedAt,
          state,
          cStat: null,
          latencyMs: 0,
        }))
      );
      await scheduler.runOnce('production');
      expect(store.getHistory).toHaveBeenCalledWith('production', 'NFe:SP', '6h');
      expect(types()).toEqual(['SERVICE_RECOVERED']);
    });

    it('sem snapshot, a primeira rodada só semeia', async () => {
      const { scheduler, types } = restart(null, 'DOWN');
      await scheduler.runOnce('production');
      expect(types()).toEqual([]);
    });

    it('usa a leitura no limite de idade e ignora a mais velha', async () => {
      const atLimit = restart('OPERATIONAL', 'DOWN', RESTORE_MAX_AGE_MS);
      await atLimit.scheduler.runOnce('production');
      expect(atLimit.types()).toEqual(['SERVICE_DOWN']);

      const older = restart('OPERATIONAL', 'DOWN', RESTORE_MAX_AGE_MS + 1);
      await older.scheduler.runOnce('production');
      expect(older.types()).toEqual([]);
    });

    it('falha ao ler o snapshot não impede a rodada', async () => {
      const { store, scheduler, types } = restart(new Error('Redis fora'), 'DOWN');
      await scheduler.runOnce('production');
      expect(store.saveSnapshot).toHaveBeenCalledOnce();
      expect(types()).toEqual([]);
    });

    it('duas rodadas simultâneas no boot esperam a mesma leitura e avisam uma vez', async () => {
      const { store, scheduler, types } = restart('OPERATIONAL', 'DOWN');
      await Promise.all([scheduler.runOnce('production'), scheduler.runOnce('production')]);
      expect(store.getSnapshot).toHaveBeenCalledOnce();
      expect(types()).toEqual(['SERVICE_DOWN']);
    });
  });
});
