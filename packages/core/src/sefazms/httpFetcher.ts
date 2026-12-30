import { withAttempts } from '../domain/retry.js';
import { createPortalClient, PROJECT_USER_AGENT } from '../http/portalClient.js';
import type { SefazMsFetcher } from './SefazMsCollector.js';

/**
 * Fetcher da página da SEFAZ-MS para Node. Ela responde em cerca de 1 s a quem a alcança,
 * e nunca a algumas máquinas do Actions: por isso o prazo é curto e há uma nova tentativa
 * só. Na rodada perdida, vale a leitura anterior (`SefazMsCollector`). O User-Agent
 * identifica o projeto para quem mantém a página.
 */
export function createHttpSefazMsFetcher(timeoutMs = 10_000): SefazMsFetcher {
  const http = createPortalClient(timeoutMs, PROJECT_USER_AGENT);
  return (url) =>
    withAttempts(async () => {
      const res = await http.get<ArrayBuffer>(url);
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(res.data).toString('utf8');
    }, 2);
}
