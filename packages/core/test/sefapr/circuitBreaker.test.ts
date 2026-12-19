import { describe, expect, it, vi } from 'vitest';
import {
  memoryBreakerStore,
  SEFAPR_MAX_FAILURES,
  SEFAPR_OPEN_MS,
  SefaPrRateLimitError,
  withSefaPrBreaker,
} from '../../src/sefapr/circuitBreaker.js';
import { retryAfterMs } from '../../src/sefapr/httpFetcher.js';

const URL = 'https://monitornacionaldfe.com.br/api/status?document=BPE';

function setup() {
  let clock = 1_000_000;
  const api = vi.fn<(url: string) => Promise<string>>();
  const store = memoryBreakerStore();
  const call = withSefaPrBreaker(api, store, () => clock);
  return { api, call, store, advance: (ms: number) => (clock += ms) };
}

describe('withSefaPrBreaker', () => {
  it('num 429, não chama de novo até o prazo que a API deu', async () => {
    const { api, call, advance } = setup();
    api.mockRejectedValueOnce(new SefaPrRateLimitError(31_000)).mockResolvedValue('{}');

    await expect(call(URL)).rejects.toThrow('429');
    advance(30_999);
    await expect(call(URL)).rejects.toThrow('em pausa');
    expect(api).toHaveBeenCalledTimes(1);

    advance(1);
    await expect(call(URL)).resolves.toBe('{}');
  });

  it('depois de falhas seguidas, pausa; passado o prazo, uma falha só abre de novo', async () => {
    const { api, call, advance } = setup();
    api.mockRejectedValue(new Error('timeout'));

    for (let i = 0; i < SEFAPR_MAX_FAILURES; i += 1) {
      await expect(call(URL)).rejects.toThrow('timeout');
    }
    await expect(call(URL)).rejects.toThrow('em pausa');
    expect(api).toHaveBeenCalledTimes(SEFAPR_MAX_FAILURES);

    advance(SEFAPR_OPEN_MS);
    await expect(call(URL)).rejects.toThrow('timeout');
    await expect(call(URL)).rejects.toThrow('em pausa');
  });

  it('uma resposta boa no meio zera a contagem', async () => {
    const { api, call, store } = setup();
    api.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue('{}');
    await expect(call(URL)).rejects.toThrow('timeout');
    await call(URL);
    expect(store.load()).toEqual({ failures: 0, openUntil: 0 });
  });

  it('a resposta boa de um documento não desfaz a pausa que o 429 do outro abriu', async () => {
    const { api, call } = setup();
    let finish = (_body: string): void => {};
    api
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockRejectedValueOnce(new SefaPrRateLimitError(60_000));
    const slow = call(URL);
    await expect(call(URL)).rejects.toThrow('429');
    finish('{}');
    await slow;
    await expect(call(URL)).rejects.toThrow('em pausa');
  });
});

describe('retryAfterMs', () => {
  it.each([
    [{ 'x-ratelimit-reset': '31' }, 31_000],
    [{ 'retry-after': '90', 'x-ratelimit-reset': '31' }, 90_000],
    [{}, 60_000],
    [{ 'x-ratelimit-reset': 'abc' }, 60_000],
    [{ 'x-ratelimit-reset': '1797634003' }, 3_600_000],
  ])('%o → %d ms', (headers, expected) => {
    expect(retryAfterMs(headers)).toBe(expected);
  });
});
