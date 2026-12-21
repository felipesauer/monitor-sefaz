import axios from 'axios';
import type { SefazMsFetcher } from './SefazMsCollector.js';

/**
 * Fetcher da página da SEFAZ-MS para Node. Timeout curto e nenhuma nova
 * tentativa: com a página fora, a fonte fica de fora daquela rodada. O
 * User-Agent identifica o projeto para quem mantém a página.
 */
export function createHttpSefazMsFetcher(timeoutMs = 15_000): SefazMsFetcher {
  const http = axios.create({
    timeout: timeoutMs,
    headers: {
      Accept: 'text/html',
      'User-Agent': 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)',
    },
    responseType: 'text',
  });
  return async (url) => {
    const res = await http.get<string>(url);
    return String(res.data);
  };
}
