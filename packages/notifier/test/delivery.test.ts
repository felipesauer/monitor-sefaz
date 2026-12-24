import { describe, it, expect, vi, afterEach } from 'vitest';
import { DocumentType, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import { detectTransitions } from '../src/diff.js';
import { parseNotifierConfig } from '../src/config.js';
import { Notifier } from '../src/Notifier.js';
import { postJson, type Channel, type FetchLike } from '../src/channels/Channel.js';

const AT = '2026-12-23T12:00:00.000Z';
const SVRS = 'AC AL AP CE DF ES MA PA PB PE PI RJ RN RO RR SC SE TO BA'.split(' ');
const DOCS = Object.values(DocumentType);
/** Todos os canais que juntam eventos, com o tamanho máximo do texto de cada um. */
const CHANNELS: Record<string, { env: Record<string, string>; max: number }> = {
  discord: { env: { NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord/x' }, max: 4096 },
  slack: { env: { NOTIFY_SLACK_WEBHOOK_URL: 'https://slack/x' }, max: 4000 },
  telegram: {
    env: { NOTIFY_TELEGRAM_BOT_TOKEN: 'T', NOTIFY_TELEGRAM_CHAT_ID: '1' },
    max: 4096,
  },
  teams: { env: { NOTIFY_TEAMS_WEBHOOK_URL: 'https://teams/x' }, max: 28_000 },
  'google-chat': { env: { NOTIFY_GOOGLE_CHAT_WEBHOOK_URL: 'https://chat/x' }, max: 4096 },
  ntfy: { env: { NOTIFY_NTFY_URL: 'https://ntfy/x' }, max: 4096 },
};

/** O texto que conta para o limite do canal, lido do corpo enviado. */
function textOf(channel: string, body: string): string {
  const json = JSON.parse(body);
  switch (channel) {
    case 'discord':
      return json.embeds[0].description;
    case 'slack':
      return json.attachments[0].text;
    case 'ntfy':
      return json.message;
    case 'teams':
      return body; // o limite do Teams é o da mensagem inteira
    default:
      return json.text;
  }
}

function fleet(
  state: 'OPERATIONAL' | 'DOWN',
  ufs: readonly string[] = SVRS,
  authorizer?: string
): Parameters<typeof detectTransitions>[1] {
  return DOCS.flatMap((document) =>
    ufs.map((uf) => ({
      id: `${document}:${uf}`,
      uf,
      document,
      state,
      cStat: 109,
      source: 'svrs' as const,
      authorizer: authorizer ?? uf,
    }))
  );
}

const outage = detectTransitions(
  fleet('OPERATIONAL', SVRS, 'SVRS'),
  fleet('DOWN', SVRS, 'SVRS'),
  AT
);

const note = (title: string): NotificationEventDTO => ({
  type: 'TECHNICAL_NOTE',
  occurredAt: AT,
  payload: { title },
});

/** `fetch` falso que guarda os corpos e responde 200. */
function sink(): { bodies: string[]; fetchImpl: FetchLike } {
  const bodies: string[] = [];
  return {
    bodies,
    fetchImpl: async (_url, init) => {
      bodies.push(init.body);
      return { ok: true, status: 200 };
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('queda grande', () => {
  it('uma queda do SVRS em todos os documentos vira uma mensagem por canal', async () => {
    expect(outage).toHaveLength(DOCS.length * SVRS.length);
    for (const [name, { env }] of Object.entries(CHANNELS)) {
      const { bodies, fetchImpl } = sink();
      const result = await new Notifier(parseNotifierConfig(env, { fetchImpl })).notify(outage);
      expect(result, name).toEqual({ sent: outage.length, failed: 0 });
      expect(bodies, name).toHaveLength(1);
      expect(bodies[0], name).toContain(`SVRS: NF-e fora do ar em ${SVRS.join(', ')}`);
    }
  });

  it('separa por tipo e junta por autorizador; UF com autorizador próprio fica sem prefixo', async () => {
    const { bodies, fetchImpl } = sink();
    const change = (
      uf: string,
      authorizer: string,
      from: 'OPERATIONAL' | 'DOWN',
      to: 'OPERATIONAL' | 'DOWN' | 'SLOWDOWN'
    ) => {
      const s = {
        id: `CTe:${uf}`,
        uf,
        document: DocumentType.CTe,
        cStat: null,
        authorizer,
        source: undefined,
      };
      return detectTransitions([{ ...s, state: from }], [{ ...s, state: to }], AT);
    };
    await new Notifier(parseNotifierConfig(CHANNELS.discord!.env, { fetchImpl })).notify([
      ...change('SP', 'SP', 'OPERATIONAL', 'DOWN'),
      ...change('AC', 'SVRS', 'OPERATIONAL', 'DOWN'),
      ...change('MT', 'MT', 'OPERATIONAL', 'DOWN'),
      ...change('PR', 'PR', 'OPERATIONAL', 'SLOWDOWN'),
      ...change('MS', 'MS', 'OPERATIONAL', 'SLOWDOWN'),
      ...change('RS', 'RS', 'DOWN', 'OPERATIONAL'),
    ]);
    expect(
      bodies.map((b) => JSON.parse(b).embeds[0]).map((e) => `${e.title}\n${e.description}`)
    ).toEqual([
      '🔴 Serviço fora do ar\nCT-e fora do ar em SP, MT\nSVRS: CT-e fora do ar em AC',
      '🟡 Serviço instável\nCT-e instável em PR, MS',
      '🟢 Serviço normalizado\nCT-e voltou ao normal em RS',
    ]);
  });

  it('o aviso atrasado, de outra rodada, sai em mensagem própria, com a hora dele', async () => {
    const { bodies, fetchImpl } = sink();
    const sp = {
      id: 'NFe:SP',
      uf: 'SP',
      document: DocumentType.NFe,
      cStat: null,
      source: undefined,
    };
    const down = (at: string) =>
      detectTransitions([{ ...sp, state: 'OPERATIONAL' }], [{ ...sp, state: 'DOWN' }], at);
    const late = '2026-12-23T11:55:00.000Z';
    await new Notifier(parseNotifierConfig(CHANNELS.discord!.env, { fetchImpl })).notify([
      ...down(late),
      ...down(AT),
    ]);
    expect(bodies.map((b) => JSON.parse(b).embeds[0].timestamp)).toEqual([late, AT]);
  });

  it('o webhook genérico segue com um evento por envio, com o autorizador no payload', async () => {
    const { bodies, fetchImpl } = sink();
    const env = { NOTIFY_WEBHOOK_URL: 'https://meu/hook' };
    const result = await new Notifier(parseNotifierConfig(env, { fetchImpl })).notify(outage);
    expect(result).toEqual({ sent: outage.length, failed: 0 });
    expect(bodies).toHaveLength(outage.length);
    expect(JSON.parse(bodies[0]!)).toMatchObject({
      type: 'SERVICE_DOWN',
      serviceId: outage[0]!.serviceId,
      payload: { authorizer: 'SVRS' },
    });
  });

  it.each(Object.entries(CHANNELS))(
    'texto maior que o limite se divide sem perder nada (%s)',
    async (name, { env, max }) => {
      const { bodies, fetchImpl } = sink();
      const events = Array.from({ length: 150 }, (_, i) =>
        note(`NT ${i}# <atenção> & ${'ç'.repeat(150)}`)
      );
      const result = await new Notifier(parseNotifierConfig(env, { fetchImpl })).notify(events);
      expect(result).toEqual({ sent: 150, failed: 0 });
      expect(bodies.length).toBeGreaterThan(1);
      expect(bodies.length).toBeLessThan(20);
      const all = bodies.map((b) => textOf(name, b));
      for (const text of all) {
        const size = ['google-chat', 'ntfy', 'teams'].includes(name)
          ? Buffer.byteLength(text)
          : text.length;
        expect(size).toBeLessThanOrEqual(max);
      }
      for (let i = 0; i < 150; i += 1) expect(all.join('\n')).toContain(`NT ${i}#`);
    }
  );

  it('muitas linhas curtas também cabem no limite do Teams', async () => {
    const { bodies, fetchImpl } = sink();
    const events = Array.from({ length: 800 }, (_, i) => note(`NT "${i}"`));
    await new Notifier(parseNotifierConfig(CHANNELS.teams!.env, { fetchImpl })).notify(events);
    for (const body of bodies) expect(Buffer.byteLength(body)).toBeLessThanOrEqual(28_000);
    expect(bodies.join('')).toContain('NT \\"799\\"');
  });

  it.each(Object.entries(CHANNELS))('um texto só, enorme, é cortado (%s)', async (name, c) => {
    const { bodies, fetchImpl } = sink();
    await new Notifier(parseNotifierConfig(c.env, { fetchImpl })).notify([
      note('&'.repeat(40_000)),
    ]);
    expect(bodies).toHaveLength(1);
    const text = textOf(name, bodies[0]!);
    expect(text).toContain('…');
    expect(text.length).toBeLessThanOrEqual(c.max);
    if (name === 'telegram') expect(text).toMatch(/(&amp;)+…\n[^&]+$/); // nenhuma entidade partida
  });
});

describe('limite de taxa', () => {
  const limited = (statuses: number[], extra: object = {}) => {
    let i = 0;
    const waits: number[] = [];
    const fetchImpl: FetchLike = vi.fn(async () => {
      const status = statuses[Math.min(i++, statuses.length - 1)]!;
      return { ok: status < 300, status, ...(status === 429 ? extra : {}) };
    });
    return { fetchImpl, waits, sleep: async (ms: number) => void waits.push(ms) };
  };
  const header = (value: string) => ({ headers: new Headers({ 'Retry-After': value }) });

  it('espera o Retry-After e tenta de novo, mais de uma vez', async () => {
    const t = limited([429, 429, 429, 204], header('2'));
    await postJson('https://x', {}, t);
    expect(t.waits).toEqual([2000, 2000, 2000]);
  });

  it('lê a espera do corpo, como o Discord e o Telegram mandam', async () => {
    const discord = limited([429, 204], { text: async () => '{"retry_after":1.25}' });
    await postJson('https://x', {}, discord);
    expect(discord.waits).toEqual([1250]);
    const telegram = limited([429, 200], { text: async () => '{"parameters":{"retry_after":3}}' });
    await postJson('https://x', {}, telegram);
    expect(telegram.waits).toEqual([3000]);
  });

  it('aceita data no Retry-After; sem espera informada, aumenta a cada tentativa', async () => {
    const date = limited([429, 200], header(new Date(Date.now() + 5000).toUTCString()));
    await postJson('https://x', {}, date);
    expect(date.waits[0]).toBeGreaterThan(3000);
    expect(date.waits[0]).toBeLessThanOrEqual(5000);
    const none = limited([429, 429, 200], { text: async () => 'devagar' });
    await postJson('https://x', {}, none);
    expect(none.waits).toEqual([1000, 2000]);
  });

  it('aceita o fetch nativo como transporte', async () => {
    const answers = [
      new Response('{"retry_after":2}', { status: 429 }),
      new Response(null, { status: 204 }),
    ];
    const waits: number[] = [];
    await postJson(
      'https://x',
      {},
      {
        fetchImpl: async () => answers.shift()!,
        sleep: async (ms) => void waits.push(ms),
      }
    );
    expect(waits).toEqual([2000]);
  });

  it('não espera mais do que o teto: falha na hora, com o HTTP 429', async () => {
    const t = limited([429], header('3600'));
    await expect(postJson('https://x', {}, t)).rejects.toMatchObject({ status: 429 });
    expect(t.waits).toEqual([]);
  });

  it('desiste de um canal que só responde 429', async () => {
    const t = limited([429], header('0'));
    await expect(postJson('https://x', {}, t)).rejects.toThrow('HTTP 429');
    expect(vi.mocked(t.fetchImpl).mock.calls.length).toBeLessThan(12);
  });

  it('um canal limitado a 5 envios a cada 2 s recebe todas as mensagens', async () => {
    vi.useFakeTimers();
    let bucket = 5;
    let delivered = 0;
    const refill = setInterval(() => (bucket = 5), 2000);
    const fetchImpl: FetchLike = async () => {
      if (bucket === 0) return { ok: false, status: 429, ...header('2') };
      bucket -= 1;
      delivered += 1;
      return { ok: true, status: 204 };
    };
    // Títulos longos: cada mensagem do Discord leva só um ou dois.
    const events = Array.from({ length: 24 }, (_, i) => note(`${i} ${'x'.repeat(3000)}`));
    const pending = new Notifier(parseNotifierConfig(CHANNELS.discord!.env, { fetchImpl })).notify(
      events
    );
    await vi.advanceTimersByTimeAsync(30_000);
    clearInterval(refill);
    expect(await pending).toEqual({ sent: 24, failed: 0 });
    expect(delivered).toBe(24);
  });
});

describe('fila e teto de tempo', () => {
  it('manda uma mensagem por vez no mesmo canal, na ordem', async () => {
    let inFlight = 0;
    let peak = 0;
    const order: string[] = [];
    const fetchImpl: FetchLike = async (_url, init) => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      order.push(JSON.parse(init.body).embeds[0].description.slice(0, 1));
      return { ok: true, status: 200 };
    };
    await new Notifier(parseNotifierConfig(CHANNELS.discord!.env, { fetchImpl })).notify(
      ['a', 'b', 'c'].map((t) => note(t.repeat(4000)))
    );
    expect(peak).toBe(1);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('canal travado não segura os outros nem passa do teto, e o pedido é cancelado', async () => {
    vi.useFakeTimers();
    const signals: (AbortSignal | undefined)[] = [];
    const hang: FetchLike = (_url, init) => {
      signals.push(init.signal);
      return new Promise(() => {});
    };
    const config = parseNotifierConfig(
      { NOTIFY_WEBHOOK_URL: 'https://meu/hook' },
      { fetchImpl: hang, maxTotalMs: 15_000 }
    );
    let settled = 0;
    const started = Date.now();
    const pending = new Notifier(config).notify(outage).finally(() => (settled = Date.now()));
    await vi.advanceTimersByTimeAsync(60_000);
    const result = await pending;
    expect(settled - started).toBeLessThan(16_000);
    expect(result).toMatchObject({ sent: 0, failed: outage.length });
    expect(result.failures!.map((f) => f.reason)).toContain('tempo esgotado');
    expect(signals.every((s) => s?.aborted)).toBe(true);
  });

  it('o teto vale também para um canal próprio que nunca responde', async () => {
    vi.useFakeTimers();
    const stuck: Channel = { name: 'meu', send: () => new Promise(() => {}) };
    const pending = new Notifier({
      channels: [stuck],
      eventFilter: null,
      maxTotalMs: 1000,
    }).notify([note('x')]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual({
      sent: 0,
      failed: 1,
      failures: [{ channel: 'meu', reason: 'tempo esgotado', events: 1 }],
      undelivered: [{ event: note('x'), channels: ['meu'] }],
    });
  });
});
