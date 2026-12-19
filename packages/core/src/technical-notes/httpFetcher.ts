import { decodePortalBody } from '../http/decodeBody.js';
import { createPortalClient } from '../http/portalClient.js';
import type { TechnicalNotesFetcher } from './TechnicalNotesProvider.js';

/**
 * Fetcher das Notas Técnicas para Node (axios + cookie jar). Mesma estratégia do
 * fetcher do SVRS/disponibilidade: o portal usa AspxAutoDetectCookieSupport. A
 * página declara ISO-8859-1 no `<meta>`, mas vem em UTF-8 e diz isso no header;
 * vale o header.
 */
export function createHttpTechnicalNotesFetcher(
  timeoutMs = 20_000,
  userAgent?: string
): TechnicalNotesFetcher {
  const http = createPortalClient(timeoutMs, userAgent);
  return async (url) => {
    const res = await http.get<ArrayBuffer>(url);
    return decodePortalBody(res.data, res.headers['content-type']);
  };
}

/** Baixa um PDF de um portal; `null` quando a resposta não é um PDF. */
export type PdfFetcher = (url: string) => Promise<Uint8Array | null>;

/**
 * Fetcher dos arquivos das Notas Técnicas para Node, com o mesmo cliente dos
 * portais (cookie jar e as raízes que o Node ainda não traz, como a ISRG Root
 * YR do Portal da NF-e). Devolve os bytes só quando a resposta é 200 e começa
 * com `%PDF`, e desiste de arquivos maiores que `maxBytes`. Erro de rede vira
 * exceção, para quem chama contar as falhas.
 */
export function createHttpPdfFetcher(
  timeoutMs = 30_000,
  maxBytes = 20_000_000,
  userAgent?: string
): PdfFetcher {
  const http = createPortalClient(timeoutMs, userAgent);
  return async (url) => {
    const res = await http.get<ArrayBuffer>(url, {
      headers: { Accept: 'application/pdf,*/*' },
      maxContentLength: maxBytes,
    });
    if (res.status !== 200) return null;
    const bytes = new Uint8Array(res.data);
    const magic = String.fromCharCode(...bytes.subarray(0, 4));
    return magic === '%PDF' ? bytes : null;
  };
}
