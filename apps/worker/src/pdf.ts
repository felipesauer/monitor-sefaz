/**
 * `GET /pdf?url=…`: repassa o PDF de uma Nota Técnica para o navegador abrir
 * na própria página, em vez de baixar. Os portais servem os arquivos com
 * `Content-Disposition: attachment` e sem CORS, então o site não consegue
 * mostrá-los num visualizador direto da fonte.
 *
 * Só aceita os portais oficiais de onde vêm as NTs do feed, e só responde se o
 * arquivo for mesmo um PDF (começa com `%PDF`). Qualquer outra coisa volta com
 * erro, para a rota não virar um repasse aberto.
 */

import { PORTAL_FILE_HOSTS } from '@monitor-sefaz/contracts';
import { safeDecode } from './decode.js';

/** Portais de onde vêm os PDFs das Notas Técnicas. */
export const PDF_HOSTS: ReadonlySet<string> = new Set(PORTAL_FILE_HOSTS);

/** Limite de tamanho: as NTs têm de algumas centenas de KB a poucos MB. */
export const PDF_MAX_BYTES = 25 * 1024 * 1024;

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
 * Nome do arquivo para o "salvar como" do visualizador. Um `%` solto no nome
 * ("NT_100%.pdf") não é escape: o nome fica como veio.
 */
function fileName(url: URL, upstream: Response): string {
  const disposition = upstream.headers.get('Content-Disposition') ?? '';
  const quoted = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  const raw = quoted
    ? (safeDecode(quoted) ?? quoted)
    : url.pathname.split('/').pop() || 'documento';
  const clean = raw.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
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
  fetchImpl: typeof fetch = fetch
): Promise<Response | PdfError> {
  const url = allowedPdfUrl(raw);
  if (!url) return { status: 400, message: 'endereço fora dos portais aceitos' };

  const get = (target: string) =>
    fetchImpl(target, {
      redirect: 'follow',
      cf: { cacheTtl: PDF_CACHE_SECONDS, cacheEverything: true },
    } as RequestInit);
  let upstream: Response;
  try {
    upstream = await get(url.href);
  } catch {
    // O portal da NF-e passou a usar uma raiz (ISRG Root YR) que o fetch do
    // Worker ainda não reconhece, e o https falha antes de qualquer resposta.
    // Nesse caso tenta o mesmo arquivo por http; o %PDF continua conferido.
    try {
      const plain = new URL(url.href);
      plain.protocol = 'http:';
      upstream = await get(plain.href);
    } catch {
      return { status: 502, message: 'o portal não respondeu' };
    }
  }
  if (!upstream.ok || !upstream.body) {
    return { status: 502, message: `o portal respondeu ${upstream.status}` };
  }
  // Um redirecionamento para fora dos portais não é seguido adiante.
  if (upstream.url && !allowedPdfUrl(upstream.url)) {
    return { status: 502, message: 'o portal redirecionou para outro endereço' };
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
      'Content-Disposition': `inline; filename="${fileName(url, upstream)}"`,
      'Cache-Control': `public, max-age=${PDF_CACHE_SECONDS}`,
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}
