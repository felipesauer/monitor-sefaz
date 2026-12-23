import { withAttempts } from '../domain/retry.js';
import { createHttpClient } from '../http/httpClient.js';
import type { SefazMsFetcher } from './SefazMsCollector.js';

/**
 * Fetcher da página da SEFAZ-MS para Node. Timeout curto e uma nova tentativa só: a
 * NF3e de MS não tem outra fonte, e uma falha passageira a deixava sem leitura na
 * rodada. O User-Agent identifica o projeto para quem mantém a página.
 */
export function createHttpSefazMsFetcher(timeoutMs = 15_000): SefazMsFetcher {
  const http = createHttpClient({
    timeout: timeoutMs,
    headers: {
      Accept: 'text/html',
      'User-Agent': 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)',
    },
    responseType: 'text',
  });
  return (url) => withAttempts(async () => String((await http.get<string>(url)).data), 2);
}
