import axios from 'axios';
import type { SefaPrFetcher } from './SefaPrProvider.js';

/**
 * Fetcher da SEFA-PR para Node. Timeout curto e nenhuma nova tentativa: a API é de
 * terceiro, com limite de 120 requisições por minuto, e a coleta não insiste
 * quando ela está fora. O User-Agent identifica o projeto para quem mantém a API.
 */
export function createHttpSefaPrFetcher(timeoutMs = 10_000): SefaPrFetcher {
  const http = axios.create({
    timeout: timeoutMs,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)',
    },
    responseType: 'text',
    validateStatus: (status) => status >= 200 && status < 300,
  });
  return async (url) => {
    const res = await http.get<string>(url);
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  };
}
