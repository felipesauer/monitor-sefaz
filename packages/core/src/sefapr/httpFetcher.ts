import { createHttpClient } from '../http/httpClient.js';
import { SefaPrRateLimitError } from './circuitBreaker.js';
import type { SefaPrFetcher } from './SefaPrProvider.js';

/**
 * Quanto esperar depois de um 429: o `retry-after` ou o `x-ratelimit-reset`, que
 * a API manda em segundos. Sem um número, 1 minuto (a janela do limite); no
 * máximo 1 hora, para um valor estranho não desligar a fonte.
 */
export function retryAfterMs(headers: Record<string, unknown>): number {
  const seconds = [headers['retry-after'], headers['x-ratelimit-reset']]
    .map(Number)
    .find((n) => Number.isFinite(n) && n > 0);
  return Math.min(seconds ?? 60, 3600) * 1000;
}

/**
 * Fetcher da SEFA-PR para Node. Timeout curto e nenhuma nova tentativa: a API é de
 * terceiro, com limite de 120 requisições por minuto, e a coleta não insiste
 * quando ela está fora. O User-Agent identifica o projeto para quem mantém a API.
 */
export function createHttpSefaPrFetcher(timeoutMs = 10_000): SefaPrFetcher {
  const http = createHttpClient({
    timeout: timeoutMs,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)',
    },
    responseType: 'text',
    validateStatus: (status) => (status >= 200 && status < 300) || status === 429,
  });
  return async (url) => {
    const res = await http.get<string>(url);
    if (res.status === 429) throw new SefaPrRateLimitError(retryAfterMs(res.headers));
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  };
}
