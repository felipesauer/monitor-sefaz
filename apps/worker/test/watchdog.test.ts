import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  COLLECTION_REMIND_EVERY_MS as REMIND_EVERY_MS,
  COLLECTION_STALE_AFTER_MS as STALE_AFTER_MS,
  KV_ROUND_KEY,
} from '@monitor-sefaz/contracts';
import worker, { type Env } from '../src/index.js';
import {
  checkFreshness,
  CRON_INTERVAL_MS,
  lastCollectionAt,
  PENDING_ALERT_KEY,
  shouldAlert,
  shouldAlertUnreadable,
} from '../src/watchdog.js';

const GENERATED = '2026-12-15T12:00:00.000Z';
const T0 = Date.parse(GENERATED);
const MIN = 60_000;

/** Mesmo formato do `encodeKvRound`: resumo, snapshot e histórico, uma linha cada. */
function round(generatedAt: string): string {
  return `${JSON.stringify({ generatedAt, total: 1 })}\n${JSON.stringify({ generatedAt })}\n{}`;
}

function kvWith(text: string | null): KVNamespace {
  return {
    get: vi.fn(async (key: string) => (key === KV_ROUND_KEY ? text : null)),
    put: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  } as unknown as KVNamespace;
}

describe('lastCollectionAt', () => {
  it('lê o generatedAt do resumo, na primeira linha', () => {
    expect(lastCollectionAt(round(GENERATED))).toBe(GENERATED);
  });

  it('formato inesperado ou data ilegível → null', () => {
    expect(lastCollectionAt('sem quebra de linha')).toBeNull();
    expect(lastCollectionAt('{não é json\n{}\n{}')).toBeNull();
    expect(lastCollectionAt(round('ontem'))).toBeNull();
  });
});

describe('shouldAlert', () => {
  it('não avisa antes do limite', () => {
    expect(shouldAlert(STALE_AFTER_MS - 1)).toBe(false);
  });

  it('avisa numa única execução do cron ao cruzar o limite', () => {
    const hits = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) =>
      shouldAlert(STALE_AFTER_MS + i * CRON_INTERVAL_MS)
    );
    expect(hits).toEqual([0]);
  });

  it('repete o aviso a cada 6 h enquanto seguir parada', () => {
    expect(shouldAlert(STALE_AFTER_MS + REMIND_EVERY_MS)).toBe(true);
    expect(shouldAlert(STALE_AFTER_MS + REMIND_EVERY_MS + CRON_INTERVAL_MS)).toBe(false);
  });
});

describe('shouldAlertUnreadable', () => {
  it('num dia inteiro de cron, avisa quatro vezes, uma a cada 6 h', () => {
    const midnight = Date.parse('2026-12-15T00:00:00.000Z');
    const runs = Array.from({ length: 288 }, (_, i) => midnight + i * CRON_INTERVAL_MS + 1500);
    const hours = runs.filter(shouldAlertUnreadable).map((t) => new Date(t).getUTCHours());
    expect(hours).toEqual([0, 6, 12, 18]);
  });
});

describe('checkFreshness', () => {
  const discord = { NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.example/hook' };

  it('coleta recente: não avisa nem chama a rede', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204 }));
    const kv = kvWith(round(GENERATED));
    const result = await checkFreshness({ HISTORY: kv, ...discord }, T0 + 6 * MIN, fetchImpl);

    expect(result).toMatchObject({ lastCollectionAt: GENERATED, stale: false, alerted: false });
    expect(kv.get).toHaveBeenCalledWith(KV_ROUND_KEY, { type: 'text' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('parada há 30 min: manda COLLECTION_STALE pelos canais configurados', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204 }));
    const result = await checkFreshness(
      { HISTORY: kvWith(round(GENERATED)), ...discord },
      T0 + STALE_AFTER_MS + MIN,
      fetchImpl
    );

    expect(result).toMatchObject({ stale: true, alerted: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe(discord.NOTIFY_DISCORD_WEBHOOK_URL);
    expect(init.body).toContain('Coleta parada');
    expect(init.body).toContain('há 31 min');
  });

  it('canal que recusa o aviso aparece no log, sem a URL do webhook', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkFreshness(
      { HISTORY: kvWith(round(GENERATED)), ...discord },
      T0 + STALE_AFTER_MS + MIN,
      async () => ({ ok: false, status: 404 })
    );

    const lines = error.mock.calls.map(([line]) => String(line));
    error.mockRestore();
    expect(lines).toContain('Aviso de coleta parada não entregue: discord: HTTP 404 (1 aviso)');
    expect(lines.join('\n')).not.toContain(discord.NOTIFY_DISCORD_WEBHOOK_URL);
  });

  it('parada há 30 min: pede ao Actions a issue de coleta parada', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204, text: async () => '' }));
    const result = await checkFreshness(
      {
        HISTORY: kvWith(round(GENERATED)),
        GITHUB_DISPATCH_TOKEN: 'tok',
        GITHUB_REPOSITORY: 'dono/repo',
      },
      T0 + STALE_AFTER_MS + MIN,
      fetchImpl
    );

    expect(result).toMatchObject({ stale: true, alerted: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe(
      'https://api.github.com/repos/dono/repo/actions/workflows/collection-stalled.yml/dispatches'
    );
    expect(JSON.parse(init.body)).toEqual({
      ref: 'main',
      inputs: { last_collection_at: GENERATED, minutes_since: '31' },
    });
  });

  it('fora do marco não pede a issue de novo', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204 }));
    await checkFreshness(
      {
        HISTORY: kvWith(round(GENERATED)),
        GITHUB_DISPATCH_TOKEN: 'tok',
        GITHUB_REPOSITORY: 'dono/repo',
      },
      T0 + STALE_AFTER_MS + 20 * MIN,
      fetchImpl
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('ainda parada, fora do marco: só registra, sem repetir o aviso', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204 }));
    const result = await checkFreshness(
      { HISTORY: kvWith(round(GENERATED)), ...discord },
      T0 + STALE_AFTER_MS + 20 * MIN,
      fetchImpl
    );
    expect(result).toMatchObject({ stale: true, alerted: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  describe('sem rodada legível', () => {
    const MARK = Date.parse('2026-12-15T12:01:00.000Z');
    const env = {
      ...discord,
      GITHUB_DISPATCH_TOKEN: 'tok',
      GITHUB_REPOSITORY: 'dono/repo',
    };

    it.each([
      ['ausente', null],
      ['vazia', ''],
      ['lixo', 'lixo'],
      ['resumo ilegível', '{cortado\n{}\n{}'],
      ['cortada no meio', `${JSON.stringify({ generatedAt: GENERATED })}\n{}`],
    ])('%s: avisa pelos canais e pede a issue, no marco', async (_name, text) => {
      const fetchImpl = vi.fn(async () => ({ ok: true, status: 204, text: async () => '' }));
      const result = await checkFreshness({ HISTORY: kvWith(text), ...env }, MARK, fetchImpl);

      expect(result).toEqual({ lastCollectionAt: null, ageMs: null, stale: true, alerted: true });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const calls = fetchImpl.mock.calls as unknown as [string, { body: string }][];
      expect(calls[0]![0]).toBe(discord.NOTIFY_DISCORD_WEBHOOK_URL);
      expect(calls[0]![1].body).toContain('Coleta parada');
      expect(calls[1]![0]).toContain('collection-stalled.yml/dispatches');
      // Hora que não é ISO: o workflow a trata como desconhecida e abre a issue.
      expect(JSON.parse(calls[1]![1].body).inputs).toEqual({
        last_collection_at: 'desconhecida',
        minutes_since: '',
      });
    });

    it('fora do marco: só registra, sem repetir a cada 5 min', async () => {
      const fetchImpl = vi.fn(async () => ({ ok: true, status: 204 }));
      const result = await checkFreshness(
        { HISTORY: kvWith(null), ...env },
        MARK + CRON_INTERVAL_MS,
        fetchImpl
      );
      expect(result).toMatchObject({ stale: true, alerted: false });
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('quando nada é entregue', () => {
    const env = { ...discord, GITHUB_DISPATCH_TOKEN: 'tok', GITHUB_REPOSITORY: 'dono/repo' };

    /** Um KV de verdade na memória, com a rodada, e uma rede que se liga e desliga. */
    function outage(text: string | null = round(GENERATED)) {
      const values = new Map<string, string>(text === null ? [] : [[KV_ROUND_KEY, text]]);
      const kv = {
        get: vi.fn(async (key: string) => values.get(key) ?? null),
        put: vi.fn(async (key: string, value: string) => void values.set(key, value)),
        delete: vi.fn(async (key: string) => void values.delete(key)),
      };
      const net = { discord: false, github: false };
      const delivered: string[] = [];
      const fetchImpl = vi.fn(async (url: string) => {
        const host = url.includes('github') ? 'github' : 'discord';
        if (!net[host]) return { ok: false, status: 404, text: async () => 'fora' };
        delivered.push(host);
        return { ok: true, status: 204, text: async () => '' };
      });
      /** Execuções do cron de `from` a `to` min depois da última rodada. */
      const cron = async (from: number, to: number) => {
        for (let m = from; m <= to; m += 5) {
          await checkFreshness(
            { ...env, HISTORY: kv as unknown as KVNamespace },
            T0 + m * MIN,
            fetchImpl as never
          );
        }
      };
      return { values, kv, net, delivered, cron };
    }

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => void vi.restoreAllMocks());

    it('tenta de novo a cada execução até entregar, e aí não repete antes das 6 h', async () => {
      const { values, kv, net, delivered, cron } = outage();
      await cron(5, 45);
      expect(delivered).toEqual([]);
      net.discord = net.github = true;
      await cron(50, 385);
      expect(delivered).toEqual(['discord', 'github']);
      expect(values.has(PENDING_ALERT_KEY)).toBe(false);
      await cron(390, 390);
      expect(delivered).toHaveLength(4);
      // A cota do KV: uma escrita pelo marco que falhou, e não uma por execução.
      expect(kv.put).toHaveBeenCalledTimes(1);
      expect(kv.delete).toHaveBeenCalledTimes(1);
    });

    it('basta um caminho entregar: o outro não faz o aviso se repetir', async () => {
      const { kv, net, delivered, cron } = outage();
      net.github = true;
      await cron(30, 385);
      expect(delivered).toEqual(['github']);
      expect(kv.put).not.toHaveBeenCalled();
    });

    it('sem rodada legível, também tenta de novo', async () => {
      const { net, delivered, cron } = outage(null);
      await cron(0, 0); // 12h UTC, o marco do relógio
      net.discord = true;
      await cron(5, 60);
      expect(delivered).toEqual(['discord']);
    });

    it('o que ficou pendente de uma parada anterior não adianta o aviso da seguinte', async () => {
      const { values, net, delivered, cron } = outage();
      await cron(30, 30);
      values.set(KV_ROUND_KEY, round(new Date(T0 + 40 * MIN).toISOString()));
      net.discord = true;
      await cron(45, 65);
      expect(delivered).toEqual([]);
      await cron(70, 120);
      expect(delivered).toEqual(['discord']);
      expect(values.has(PENDING_ALERT_KEY)).toBe(false);
    });

    it('com o KV recusando escrita, espera o marco seguinte em vez de repetir ou lançar', async () => {
      const { kv, net, delivered, cron } = outage();
      kv.put.mockRejectedValue(new Error('KV put() limit exceeded for the day.'));
      await cron(30, 35);
      net.discord = true;
      await cron(40, 390);
      expect(delivered).toEqual(['discord']);
    });

    it('sem canal nem token, não há o que tentar de novo', async () => {
      const kv = kvWith(round(GENERATED));
      const result = await checkFreshness({ HISTORY: kv }, T0 + STALE_AFTER_MS);
      expect(result).toMatchObject({ stale: true, alerted: false });
      expect(kv.put).not.toHaveBeenCalled();
    });
  });

  it('usa a hora marcada do cron: atrasos de segundos não pulam nem dobram o aviso', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      // Rodada de 12:00:05: com atrasos de 4, 6 e 5 s, o relógio nunca caía na janela.
      const env: Env = { HISTORY: kvWith(round('2026-12-15T12:00:05.000Z')), ...discord };
      const delays = [0, 0, 0, 0, 0, 0, 4, 6, 5, 40, 0, 0];
      for (const [i, delay] of delays.entries()) {
        const scheduledTime = T0 + i * CRON_INTERVAL_MS;
        vi.setSystemTime(scheduledTime + delay * 1000);
        await worker.scheduled({ scheduledTime } as ScheduledController, env);
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('avisa da coleta parada sem esperar o despacho, que não responde', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let giveUp: (() => void) | undefined;
    const fetchMock = vi.fn((url: string | URL | Request) =>
      String(url).includes('collect.yml')
        ? new Promise<Response>((_resolve, reject) => {
            giveUp = () => reject(new DOMException('sem resposta', 'TimeoutError'));
          })
        : Promise.resolve(new Response(null, { status: 204 }))
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const env: Env = {
        HISTORY: kvWith(round(GENERATED)),
        GITHUB_DISPATCH_TOKEN: 'tok',
        GITHUB_REPOSITORY: 'dono/repo',
        ...discord,
      };
      const scheduledTime = T0 + STALE_AFTER_MS;
      let finished = false;
      const run = worker.scheduled({ scheduledTime } as ScheduledController, env).then(() => {
        finished = true;
      });
      const asked = (part: string) => fetchMock.mock.calls.some(([u]) => String(u).includes(part));
      await vi.waitFor(() => expect(asked('collection-stalled.yml')).toBe(true));
      expect(asked('discord.example')).toBe(true);
      // O Worker só vive enquanto o handler não termina: ele espera o despacho também.
      expect(finished).toBe(false);
      giveUp?.();
      await run;
      expect(console.error).toHaveBeenCalledWith(
        'Despacho da coleta falhou (sem HTTP): o GitHub não respondeu em 10 s'
      );
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('sem KV ou com falha de leitura: não lança nem dá a coleta como parada', async () => {
    expect((await checkFreshness({}, T0)).stale).toBe(false);
    const broken = {
      get: vi.fn(async () => {
        throw new Error('KV fora');
      }),
    } as unknown as KVNamespace;
    expect((await checkFreshness({ HISTORY: broken }, T0)).stale).toBe(false);
  });
});
