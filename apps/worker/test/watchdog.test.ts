import { describe, it, expect, vi } from 'vitest';
import { KV_ROUND_KEY } from '@monitor-sefaz/contracts';
import {
  checkFreshness,
  CRON_INTERVAL_MS,
  lastCollectionAt,
  REMIND_EVERY_MS,
  shouldAlert,
  STALE_AFTER_MS,
} from '../src/watchdog.js';

const GENERATED = '2026-12-15T12:00:00.000Z';
const T0 = Date.parse(GENERATED);
const MIN = 60_000;

/** Mesmo formato do `encodeKvRound`: resumo, snapshot e histórico, uma linha cada. */
function round(generatedAt: string): string {
  return `${JSON.stringify({ generatedAt, total: 1 })}\n${JSON.stringify({ generatedAt })}\n{}`;
}

function kvWith(text: string | null): KVNamespace {
  return { get: vi.fn(async () => text) } as unknown as KVNamespace;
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

  it('sem KV, sem rodada ou com falha de leitura: não lança', async () => {
    expect((await checkFreshness({})).stale).toBe(false);
    expect((await checkFreshness({ HISTORY: kvWith(null) })).stale).toBe(false);
    const broken = {
      get: vi.fn(async () => {
        throw new Error('KV fora');
      }),
    } as unknown as KVNamespace;
    expect((await checkFreshness({ HISTORY: broken })).stale).toBe(false);
  });
});
