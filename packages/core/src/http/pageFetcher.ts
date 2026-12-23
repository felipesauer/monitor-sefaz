import { decodePortalBody } from './decodeBody.js';
import { createPortalClient } from './portalClient.js';

export interface PageFetcherOptions {
  /** Prazo para a resposta inteira, corpo e redirecionamentos inclusive. */
  readonly deadlineMs: number;
  /** Desiste de um corpo maior que isto, já descompactado. */
  readonly maxBytes: number;
  readonly userAgent?: string;
}

/** Baixa uma página como texto; lança em erro de rede, prazo, tamanho ou status que não é 200. */
export type PageFetcher = (url: string) => Promise<string>;

/**
 * Fetcher para uma página grande de portal, com o mesmo cliente das outras (cookie jar e
 * as raízes que o Node ainda não traz). O `timeout` do axios só conta o tempo parado: um
 * servidor que manda um byte por vez nunca o estoura. Aqui o prazo é da resposta toda.
 */
export function createHttpPageFetcher(options: PageFetcherOptions): PageFetcher {
  const http = createPortalClient(options.deadlineMs, options.userAgent);
  return async (url) => {
    const deadline = AbortSignal.timeout(options.deadlineMs);
    try {
      const res = await http.get<ArrayBuffer>(url, {
        maxContentLength: options.maxBytes,
        signal: deadline,
      });
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      return decodePortalBody(res.data, res.headers['content-type']);
    } catch (err) {
      if (deadline.aborted) {
        throw new Error(`sem a resposta inteira em ${options.deadlineMs} ms`, { cause: err });
      }
      throw err;
    }
  };
}
