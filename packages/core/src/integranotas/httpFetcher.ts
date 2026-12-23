import { Agent } from 'node:https';
import { createHttpClient } from '../http/httpClient.js';
import type { IntegraNotasFetcher } from './IntegraNotasProvider.js';

/** Fetcher do IntegraNotas para Node (axios), contra a rota JSON `/api/sefaz/<doc>`. */
export function createHttpIntegraNotasFetcher(timeoutMs = 15_000): IntegraNotasFetcher {
  const http = createHttpClient({
    // Uma conexão aberta e reaproveitada: o aquecimento abre, a busca medida usa (ADR-23).
    httpsAgent: new Agent({ keepAlive: true }),
    timeout: timeoutMs,
    headers: {
      Accept: 'application/json',
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
    },
    responseType: 'text',
    validateStatus: (s) => s >= 200 && s < 300,
  });
  const fetcher: IntegraNotasFetcher = async (url) => {
    const res = await http.get<string>(url);
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  };
  fetcher.warmUp = async (url) => {
    try {
      await http.head(url, { validateStatus: () => true });
    } catch {
      // aquecimento é só uma tentativa
    }
  };
  return fetcher;
}
