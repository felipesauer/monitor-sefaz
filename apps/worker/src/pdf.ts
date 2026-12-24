/**
 * `GET /pdf?url=…`: repassa o PDF de uma Nota Técnica para o navegador abrir
 * na própria página, em vez de baixar. Os portais servem os arquivos com
 * `Content-Disposition: attachment` e sem CORS, então o site não consegue
 * mostrá-los num visualizador direto da fonte.
 *
 * Só aceita endereços de arquivo (`isPortalFileLink`) dos portais oficiais de onde vêm
 * as NTs do feed, com limite por IP, e só responde se o arquivo for mesmo um PDF (começa
 * com `%PDF`). Qualquer outra coisa volta com erro, para a rota não virar um repasse aberto.
 */

import { isPortalFileLink, PORTAL_FILE_HOSTS } from '@monitor-sefaz/contracts';
import { safeDecode } from './decode.js';

/** Portais de onde vêm os PDFs das Notas Técnicas. */
export const PDF_HOSTS: ReadonlySet<string> = new Set(PORTAL_FILE_HOSTS);

/** Limite de tamanho: as NTs têm de algumas centenas de KB a poucos MB. */
export const PDF_MAX_BYTES = 25 * 1024 * 1024;

/** Prazo até o primeiro pedaço do arquivo; depois dele, um arquivo grande leva o que precisar. */
export const PDF_FIRST_BYTE_MS = 15_000;

/** Quantos redirecionamentos são seguidos, cada um conferido antes. */
const MAX_REDIRECTS = 3;

/** Um dia: uma NT publicada não muda de arquivo. */
export const PDF_CACHE_SECONDS = 86_400;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

/** O endereço pedido, se for https e de um dos portais aceitos. */
export function allowedPdfUrl(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || url.port) return null;
    if (!PDF_HOSTS.has(url.hostname.toLowerCase())) return null;
    url.protocol = 'https:';
    return url;
  } catch {
    return null;
  }
}

function startsWithPdf(chunk: Uint8Array): boolean {
  return PDF_MAGIC.every((byte, i) => chunk[i] === byte);
}

/**
 * Nome do arquivo para o "salvar como" do visualizador, sem aspas, barras nem
 * caracteres de controle. Um `%` solto no nome ("NT_100%.pdf") não é escape: o
 * nome fica como veio.
 */
function fileName(url: URL, upstream: Response): string {
  const disposition = upstream.headers.get('Content-Disposition') ?? '';
  const quoted = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  const encoded = quoted ?? (url.pathname.split('/').pop() || 'documento');
  const safe = (safeDecode(encoded) ?? encoded).replace(/[\p{C}"/\\]+/gu, '_');
  const clean = [...safe].slice(0, 120).join('');
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

/**
 * `Content-Disposition` com o nome sem acentos em `filename=`, para leitores antigos,
 * e o nome certo em `filename*=` (RFC 8187) quando os dois são diferentes.
 */
function inlineDisposition(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\w.\- ]+/g, '_');
  if (ascii === name) return `inline; filename="${ascii}"`;
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Busca seguindo só redirecionamentos para os portais aceitos; `null` se ele leva para fora. */
async function fetchInsidePortals(
  target: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<Response | null> {
  let next = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(next, {
      redirect: 'manual',
      signal,
      cf: { cacheTtl: PDF_CACHE_SECONDS, cacheEverything: true },
    } as RequestInit);
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('Location') : null;
    if (!location) return res;
    await res.body?.cancel().catch(() => undefined);
    const destination = new URL(location, next);
    if (!allowedPdfUrl(destination.href)) return null;
    next = destination.href;
  }
  return null;
}

export interface PdfError {
  readonly status: number;
  readonly message: string;
}

/**
 * Busca o PDF e devolve uma resposta para abrir na página, ou o erro. O corpo
 * vai em fluxo: só o primeiro pedaço é lido para conferir o `%PDF`.
 */
export async function fetchPdf(
  raw: string | null,
  cors: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
  firstByteMs: number = PDF_FIRST_BYTE_MS
): Promise<Response | PdfError> {
  const url = allowedPdfUrl(raw);
  if (!url || !isPortalFileLink(url.href)) {
    return { status: 400, message: 'o endereço não é um arquivo dos portais aceitos' };
  }

  // O prazo vale para as duas tentativas e é desligado quando o arquivo começa a chegar.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), firstByteMs);
  try {
    return await openPdf(url, cors, fetchImpl, abort.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function openPdf(
  url: URL,
  cors: Record<string, string>,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<Response | PdfError> {
  let upstream: Response | null;
  try {
    upstream = await fetchInsidePortals(url.href, fetchImpl, signal);
  } catch {
    // O portal da NF-e passou a usar uma raiz (ISRG Root YR) que o fetch do
    // Worker ainda não reconhece, e o https falha antes de qualquer resposta.
    // Nesse caso tenta o mesmo arquivo por http; o %PDF continua conferido.
    try {
      const plain = new URL(url.href);
      plain.protocol = 'http:';
      upstream = await fetchInsidePortals(plain.href, fetchImpl, signal);
    } catch {
      return { status: 502, message: 'o portal não respondeu' };
    }
  }
  if (!upstream) return { status: 502, message: 'o portal redirecionou para outro endereço' };
  if (!upstream.ok || !upstream.body) {
    return { status: 502, message: `o portal respondeu ${upstream.status}` };
  }
  const length = Number(upstream.headers.get('Content-Length') ?? 0);
  if (length > PDF_MAX_BYTES) return { status: 413, message: 'arquivo grande demais' };

  const reader = upstream.body.getReader();
  // A conexão pode cair depois do cabeçalho: vale o mesmo que não responder.
  const first = await reader.read().catch(() => null);
  if (!first) return { status: 502, message: 'o portal não respondeu' };
  if (first.done || !first.value || !startsWithPdf(first.value)) {
    await reader.cancel().catch(() => undefined);
    return { status: 415, message: 'o endereço não é um PDF' };
  }

  let sent = first.value.byteLength;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first.value);
    },
    async pull(controller) {
      const next = await reader.read();
      if (next.done) return controller.close();
      sent += next.value.byteLength;
      if (sent > PDF_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return controller.error(new Error('arquivo grande demais'));
      }
      controller.enqueue(next.value);
    },
    cancel() {
      return reader.cancel();
    },
  });

  return new Response(body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': inlineDisposition(fileName(url, upstream)),
      'Cache-Control': `public, max-age=${PDF_CACHE_SECONDS}`,
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}
