import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentType, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import { parseNotifierConfig } from '../src/config.js';
import type { Channel, FetchLike } from '../src/channels/Channel.js';
import { Notifier } from '../src/Notifier.js';
import {
  pendingToRetry,
  PENDING_MAX_AGE_MS,
  PENDING_PUBLICATION_MAX_AGE_MS,
  type StateOf,
} from '../src/pending.js';

const AT = '2026-12-23T12:00:00.000Z';
const NOW = Date.parse(AT) + 5 * 60_000;
type State = NonNullable<NotificationEventDTO['currentState']>;

const event = (
  type: NotificationEventDTO['type'],
  currentState: State,
  previousState: State = 'OPERATIONAL'
): NotificationEventDTO => ({
  type,
  serviceId: 'NFe:SP',
  uf: 'SP',
  document: DocumentType.NFe,
  previousState,
  currentState,
  cStat: 109,
  occurredAt: AT,
});
const down = event('SERVICE_DOWN', 'DOWN');
const at =
  (state?: State): StateOf =>
  () =>
    state;

/** Canal falso que falha enquanto `up` for falso e guarda o que recebeu. */
function switchable(name: string, up: boolean) {
  const received: NotificationEventDTO[] = [];
  const channel: Channel = {
    name,
    send: async (e) => {
      if (!state.up) throw new Error('fora');
      received.push(e);
    },
  };
  const state = { up, received, channel };
  return state;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Notifier.notify com pendentes', () => {
  it('devolve o que não chegou, com os canais que falharam, e tenta de novo só neles', async () => {
    const ok = switchable('ok', true);
    const a = switchable('a', false);
    const b = switchable('b', false);
    const notifier = new Notifier({
      channels: [ok.channel, a.channel, b.channel],
      eventFilter: null,
    });
    const first = await notifier.notify([down]);
    expect(first).toMatchObject({ sent: 1, failed: 2 });
    expect(first.undelivered).toEqual([{ event: down, channels: ['a', 'b'] }]);

    a.up = true;
    const second = await notifier.notify([], first.undelivered);
    expect(second).toMatchObject({ sent: 1, failed: 1 });
    expect(second.undelivered).toEqual([{ event: down, channels: ['b'] }]);

    b.up = true;
    const third = await notifier.notify([], second.undelivered);
    expect(third).toEqual({ sent: 1, failed: 0 });
    expect([ok, a, b].map((c) => c.received.length)).toEqual([1, 1, 1]);
  });

  it('o pendente vai antes e em mensagem própria: se o canal o recusa, o novo ainda sai', async () => {
    const bodies: string[] = [];
    const fetchImpl: FetchLike = async (_url, init) => {
      bodies.push(init.body);
      return init.body.includes('em SP') ? { ok: false, status: 400 } : { ok: true, status: 204 };
    };
    const notifier = new Notifier(
      parseNotifierConfig(
        { NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord/x' },
        { fetchImpl, sleep: async () => {} }
      )
    );
    const fresh = { ...down, serviceId: 'NFe:MT', uf: 'MT' };
    const result = await notifier.notify([fresh], [{ event: down, channels: ['discord'] }]);
    expect(bodies[0]).toContain('em SP');
    expect(result).toMatchObject({ sent: 1, failed: 1 });
    expect(result.undelivered).toEqual([{ event: down, channels: ['discord'] }]);
  });

  it('o canal que redireciona não volta para a fila: tentar de novo daria no mesmo', async () => {
    const notifier = new Notifier(
      parseNotifierConfig(
        { NOTIFY_WEBHOOK_URL: 'http://meu/hook' },
        { fetchImpl: async () => ({ ok: false, status: 301 }) }
      )
    );
    const result = await notifier.notify([down]);
    expect(result.failed).toBe(1);
    expect(result.undelivered).toBeUndefined();
  });

  it('ignora o pendente de canal que saiu da configuração ou de tipo filtrado', async () => {
    const ok = switchable('ok', true);
    const notifier = new Notifier({
      channels: [ok.channel],
      eventFilter: new Set(['SERVICE_RECOVERED']),
    });
    const result = await notifier.notify(
      [],
      [
        { event: down, channels: ['ok'] },
        { event: event('SERVICE_RECOVERED', 'OPERATIONAL'), channels: ['saiu'] },
      ]
    );
    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(ok.received).toEqual([]);
  });

  it('deliveriesFor diz o que vai sair e para quem, e onDelivered, o que já chegou', async () => {
    const ok = switchable('ok', true);
    const off = switchable('off', false);
    const notifier = new Notifier({
      channels: [ok.channel, off.channel],
      eventFilter: new Set(['SERVICE_DOWN']),
    });
    const events = [down, event('SERVICE_RECOVERED', 'OPERATIONAL')];
    expect(notifier.deliveriesFor(events)).toEqual([{ event: down, channels: ['ok', 'off'] }]);

    const late = { ...down, serviceId: 'NFe:MT' };
    const onDelivered = vi.fn();
    await notifier.notify(events, [{ event: late, channels: ['ok'] }], onDelivered);
    expect(onDelivered.mock.calls).toEqual([
      ['ok', [late]],
      ['ok', [down]],
    ]);
    expect(onDelivered.mock.calls[1]![1][0]).toBe(down);
    expect(new Notifier({ channels: [], eventFilter: null }).deliveriesFor(events)).toEqual([]);
  });

  it('a fila não passa do teto de tempo, e nenhum envio é cortado no meio', async () => {
    vi.useFakeTimers();
    let started = 0;
    let finished = 0;
    const slow: Channel = {
      name: 'webhook',
      send: async () => {
        started += 1;
        await new Promise((done) => setTimeout(done, 1000));
        finished += 1;
      },
    };
    const notifier = new Notifier({ channels: [slow], eventFilter: null, maxTotalMs: 30_000 });
    const pending = Array.from({ length: 200 }, (_, i) => ({
      event: { ...down, serviceId: `NFe:${i}` },
      channels: ['webhook'],
    }));
    const begin = Date.now();
    let settled = 0;
    const running = notifier.notify([down], pending).finally(() => (settled = Date.now()));
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await running;
    expect(settled - begin).toBeLessThan(31_000);
    expect(result.sent).toBeGreaterThanOrEqual(100);
    expect([started, finished]).toEqual([result.sent, result.sent]);
    expect(result.sent + result.failed).toBe(201);
    expect(result.undelivered).toHaveLength(result.failed);
  });
});

describe('pendingToRetry', () => {
  const kept = (e: NotificationEventDTO, state?: State) =>
    pendingToRetry([{ event: e, channels: ['discord'] }], at(state), NOW).retry[0]?.event ?? null;

  it.each<[string, NotificationEventDTO, State | undefined, boolean]>([
    ['queda, ainda fora', down, 'DOWN', true],
    ['queda, sem leitura agora', down, undefined, true],
    ['queda, voltou', down, 'OPERATIONAL', false],
    ['queda, em contingência', down, 'CONTINGENCY', false],
    ['lentidão que virou queda', event('SERVICE_DOWN', 'SLOWDOWN'), 'DOWN', false],
    ['volta, segue no ar', event('SERVICE_RECOVERED', 'OPERATIONAL'), 'OPERATIONAL', true],
    ['volta, em contingência', event('SERVICE_RECOVERED', 'OPERATIONAL'), 'CONTINGENCY', true],
    ['volta, caiu de novo', event('SERVICE_RECOVERED', 'OPERATIONAL'), 'DOWN', false],
    ['contingência, ainda nela', event('CONTINGENCY_ENTERED', 'CONTINGENCY'), 'CONTINGENCY', true],
    ['contingência, saiu', event('CONTINGENCY_ENTERED', 'CONTINGENCY'), 'OPERATIONAL', false],
    ['saída, voltou a ela', event('CONTINGENCY_EXITED', 'OPERATIONAL'), 'CONTINGENCY', false],
    ['NFS-e, ainda fora', { type: 'NFSE_DOWN', occurredAt: AT }, 'DOWN', true],
    ['NFS-e, voltou', { type: 'NFSE_DOWN', occurredAt: AT }, 'OPERATIONAL', false],
    ['Nota Técnica', { type: 'TECHNICAL_NOTE', occurredAt: AT }, undefined, true],
  ])('%s', (_name, e, state, holds) => {
    expect(kept(e, state) !== null).toBe(holds);
  });

  it('só a queda sai com o estado de agora; o resto tem aviso novo da mudança', () => {
    expect(kept(down, 'DOWN')).toEqual(down);
    expect(kept(down, 'SLOWDOWN')).toMatchObject({ currentState: 'SLOWDOWN', cStat: null });
    const exited = event('CONTINGENCY_EXITED', 'OPERATIONAL');
    expect(kept(exited, 'DOWN')).toEqual(exited);
    const recovered = event('SERVICE_RECOVERED', 'OPERATIONAL');
    expect(kept(recovered, 'CONTINGENCY')).toEqual(recovered);
  });

  it('descarta o que passou de 1 h ou não tem data, com uma linha por canal e motivo', () => {
    const channels = ['discord', 'slack'];
    const limit = Date.parse(AT) + PENDING_MAX_AGE_MS;
    expect(pendingToRetry([{ event: down, channels }], at('DOWN'), limit).retry).toHaveLength(1);
    const late = pendingToRetry(
      [
        { event: down, channels },
        { event: { ...down, occurredAt: 'ontem' }, channels: ['slack'] },
      ],
      at('DOWN'),
      limit + 1
    );
    expect(late).toEqual({
      retry: [],
      dropped: [
        'discord: aviso não entregue descartado, tem mais de 1 h (1)',
        'slack: aviso não entregue descartado, tem mais de 1 h (2)',
      ],
    });
    expect(
      pendingToRetry([{ event: down, channels }], at('OPERATIONAL'), NOW).dropped[0]
    ).toContain('o serviço já mudou de estado');
  });

  it('mantém publicações por até 3 dias enquanto descarta quedas após 1 h', () => {
    const channels = ['slack'];
    const fiveHoursLater = Date.parse(AT) + 5 * 60 * 60_000;
    const publicationLimit = Date.parse(AT) + PENDING_PUBLICATION_MAX_AGE_MS;
    const note: NotificationEventDTO = { type: 'TECHNICAL_NOTE', occurredAt: AT };
    const official: NotificationEventDTO = { type: 'OFFICIAL_PUBLICATION', occurredAt: AT };

    const afterFiveHours = pendingToRetry(
      [
        { event: note, channels },
        { event: official, channels },
        { event: down, channels },
      ],
      at('DOWN'),
      fiveHoursLater
    );
    expect(afterFiveHours.retry.map((entry) => entry.event.type)).toEqual([
      'TECHNICAL_NOTE',
      'OFFICIAL_PUBLICATION',
    ]);
    expect(afterFiveHours.dropped).toEqual([
      'slack: aviso não entregue descartado, tem mais de 1 h (1)',
    ]);

    expect(
      pendingToRetry([{ event: note, channels }], at(undefined), publicationLimit).retry
    ).toHaveLength(1);
    expect(
      pendingToRetry(
        [
          { event: note, channels },
          { event: official, channels },
        ],
        at(undefined),
        publicationLimit + 1
      )
    ).toEqual({
      retry: [],
      dropped: ['slack: aviso não entregue descartado, tem mais de 3 dias (2)'],
    });
  });

  it('o lembrete de Nota Técnica só é tentado de novo no mesmo dia de Brasília', () => {
    const channels = ['slack'];
    // 12:00 UTC é 09:00 em Brasília: o dia acaba às 03:00 UTC do dia seguinte.
    const reminder: NotificationEventDTO = { type: 'TECHNICAL_NOTE_REMINDER', occurredAt: AT };
    const sameDay = Date.parse('2026-12-24T02:59:00.000Z');
    expect(pendingToRetry([{ event: reminder, channels }], at(undefined), sameDay).retry).toEqual([
      { event: reminder, channels },
    ]);
    expect(
      pendingToRetry([{ event: reminder, channels }], at(undefined), sameDay + 60_000)
    ).toEqual({
      retry: [],
      dropped: ['slack: aviso não entregue descartado, o lembrete era de outro dia (1)'],
    });
  });
});

describe('pendingToRetry com paradas do SVRS', () => {
  const outage = (payload: Record<string, unknown>): NotificationEventDTO => ({
    type: 'MAINTENANCE_ANNOUNCED',
    occurredAt: AT,
    payload,
  });

  it('tenta de novo até a parada acabar, por até 3 dias', () => {
    const channels = ['slack'];
    const end = Date.parse(AT) + 2 * 60 * 60_000;
    const timed = outage({ date: AT.slice(0, 10), end: new Date(end).toISOString() });
    expect(pendingToRetry([{ event: timed, channels }], at(undefined), end - 1).retry).toHaveLength(
      1
    );
    expect(pendingToRetry([{ event: timed, channels }], at(undefined), end)).toEqual({
      retry: [],
      dropped: ['slack: aviso não entregue descartado, a parada já passou (1)'],
    });
    // Sem o fim, vale o dia inteiro em Brasília; e nada passa de 3 dias.
    const allDay = outage({ date: '2027-02-01', end: null });
    const later = Date.parse(AT) + PENDING_PUBLICATION_MAX_AGE_MS;
    expect(pendingToRetry([{ event: allDay, channels }], at(undefined), later).retry).toHaveLength(
      1
    );
    expect(pendingToRetry([{ event: allDay, channels }], at(undefined), later + 1).dropped).toEqual(
      ['slack: aviso não entregue descartado, tem mais de 3 dias (1)']
    );
  });
});
