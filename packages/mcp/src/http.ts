import { PROTOCOL_VERSIONS, handleLine, type McpServer } from './server.js';

/**
 * Transporte HTTP do MCP ("Streamable HTTP"), sem sessão e sem SSE: cada POST
 * traz uma mensagem e volta com a resposta em JSON. É o que o Worker serve em
 * `/mcp`, para assistentes que só aceitam servidor remoto (o ChatGPT, os
 * conectores do Claude na web).
 */

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'Mcp-Protocol-Version',
  'Cache-Control': 'no-store',
};

/** Corpo maior que isso não é uma chamada de ferramenta deste servidor. */
export const MAX_BODY_BYTES = 64 * 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...HEADERS },
  });
}

/** O corpo em texto, ou `null` se passar de `MAX_BODY_BYTES`: para de ler no limite. */
async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return null;
  if (!request.body) return '';
  const reader: ReadableStreamDefaultReader<Uint8Array> = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function handleMcpHttp(request: Request, server: McpServer): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== 'POST') {
    // Sem fluxo SSE do servidor para o cliente: o spec manda responder 405.
    return new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS', ...HEADERS } });
  }
  const version = request.headers.get('mcp-protocol-version');
  if (version && !(PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: `versão não suportada: ${version}` },
      },
      400
    );
  }
  const text = await readBody(request);
  if (text === null) {
    return json(
      { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'corpo grande demais' } },
      413
    );
  }
  const reply = await handleLine(server, text);
  // Só notificações e respostas: 202 sem corpo.
  if (reply === null) return new Response(null, { status: 202, headers: HEADERS });
  return json(reply);
}
