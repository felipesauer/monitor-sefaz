import { decodePortalBody } from '../http/decodeBody.js';
import { createPortalClient } from '../http/portalClient.js';
import type { TechnicalNotesFetcher } from './TechnicalNotesProvider.js';

/**
 * Fetcher das Notas Técnicas para Node (axios + cookie jar). Mesma estratégia do
 * fetcher do SVRS/disponibilidade: o portal usa AspxAutoDetectCookieSupport. A
 * página declara ISO-8859-1 no `<meta>`, mas vem em UTF-8 e diz isso no header;
 * vale o header.
 */
export function createHttpTechnicalNotesFetcher(timeoutMs = 20_000): TechnicalNotesFetcher {
  const http = createPortalClient(timeoutMs);
  return async (url) => {
    const res = await http.get<ArrayBuffer>(url);
    return decodePortalBody(res.data, res.headers['content-type']);
  };
}
