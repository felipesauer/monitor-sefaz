import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FETCH_TIMEOUT_MS,
  MAX_BATCH,
  MAX_BODY_BYTES,
  createMcpServer,
  handleLine,
  handleMcpHttp,
  siteDataSource,
  type JsonRpcResponse,
} from '../src/index.js';
import { STATUS, WEDNESDAY_1PM, fakeData } from './helpers.js';

const server = createMcpServer({ data: fakeData(), version: '1.2.3', now: () => WEDNESDAY_1PM });

async function rpc(method: string, params?: unknown): Promise<JsonRpcResponse> {
  const reply = await server.handle({ jsonrpc: '2.0', id: 1, method, params });
  return reply as JsonRpcResponse;
}

describe('createMcpServer', () => {
  it('responde ao initialize com a versão pedida, se a conhece', async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
    expect(r.result).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'monitor-sefaz', version: '1.2.3' },
    });
  });

  it('cai na versão mais nova quando não conhece a pedida', async () => {
    const r = await rpc('initialize', { protocolVersion: '1999-01-01' });
    expect((r.result as { protocolVersion: string }).protocolVersion).toBe('2025-11-25');
  });

  it('lista as nove ferramentas, todas só de leitura', async () => {
    const r = await rpc('tools/list');
    const tools = (
      r.result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }
    ).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'get_sefaz_status',
      'list_sefaz_incidents',
      'get_sefaz_uptime',
      'list_sefaz_changes',
      'get_sefaz_timeline',
      'list_sefaz_news',
      'get_svrs_maintenance',
      'get_nfse_status',
      'find_nfse_municipality',
    ]);
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it('chama uma ferramenta', async () => {
    const r = await rpc('tools/call', { name: 'get_sefaz_status', arguments: { uf: 'MT' } });
    const result = r.result as { content: { text: string }[]; isError?: boolean };
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.text).toContain('SEFAZ-MT');
  });

  it('devolve erro de argumento como resultado, para o assistente corrigir', async () => {
    const r = await rpc('tools/call', { name: 'get_sefaz_status', arguments: { uf: 'ZZ' } });
    expect(r.result).toMatchObject({ isError: true });
  });

  it('devolve falha de leitura do site como resultado com isError', async () => {
    const broken = createMcpServer({
      data: fakeData({
        status: async () => {
          throw new Error('o site respondeu HTTP 503 para status.json');
        },
      }),
      version: '1',
    });
    const r = (await broken.handle({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'get_sefaz_status' },
    })) as JsonRpcResponse;
    expect(r.result).toMatchObject({ isError: true });
    expect(JSON.stringify(r.result)).toContain('HTTP 503');
  });

  it('recusa ferramenta e método desconhecidos', async () => {
    expect((await rpc('tools/call', { name: 'apagar_tudo' })).error?.code).toBe(-32602);
    expect((await rpc('sampling/createMessage')).error?.code).toBe(-32601);
  });

  it('não responde a notificações', async () => {
    expect(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
  });

  it('responde a ping e a lotes', async () => {
    const replies = (await server.handle([
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'ping' },
    ])) as JsonRpcResponse[];
    expect(replies.map((r) => r.id)).toEqual([1, 2]);
  });

  it('devolve erro de parse para JSON inválido', async () => {
    const r = (await handleLine(server, '{nada')) as JsonRpcResponse;
    expect(r.error?.code).toBe(-32700);
  });
});

describe('handleMcpHttp', () => {
  function post(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request('https://worker.example/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  }

  it('responde em JSON a um POST', async () => {
    const res = await handleMcpHttp(post({ jsonrpc: '2.0', id: 1, method: 'ping' }), server);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('devolve 202 sem corpo para notificação', async () => {
    const res = await handleMcpHttp(
      post({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      server
    );
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  it('recusa GET (sem SSE) e versão de protocolo desconhecida', async () => {
    const get = await handleMcpHttp(new Request('https://worker.example/mcp'), server);
    expect(get.status).toBe(405);
    const old = await handleMcpHttp(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'mcp-protocol-version': '1999-01-01' }),
      server
    );
    expect(old.status).toBe(400);
  });

  it('libera o CORS no OPTIONS', async () => {
    const res = await handleMcpHttp(
      new Request('https://worker.example/mcp', { method: 'OPTIONS' }),
      server
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('argumentos e limites', () => {
  const callWith = (args: Record<string, unknown>) =>
    createMcpServer({ data: fakeData(), version: 't' }).handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'list_sefaz_incidents', arguments: args },
    });

  it('recusa parâmetro desconhecido e diz qual usar', async () => {
    const reply = JSON.stringify(await callWith({ documento: 'BPe', limite: 3 }));
    expect(reply).toContain('"isError":true');
    expect(reply).toContain('aceita: uf, document, days, ongoingOnly');
    expect(reply).toContain('Use \\"document\\".');
  });

  it('recusa "true" em texto onde espera true', async () => {
    expect(JSON.stringify(await callWith({ ongoingOnly: 'true' }))).toContain(
      'precisa ser true ou false'
    );
  });

  it('conta o limite do corpo em bytes', async () => {
    const res = await handleMcpHttp(
      new Request('https://worker.example/mcp', { method: 'POST', body: 'á'.repeat(40_000) }),
      createMcpServer({ data: fakeData(), version: 't' })
    );
    expect(res.status).toBe(413);
  });
});

describe('lote e corpo grandes demais', () => {
  const ping = (id: number) => ({ jsonrpc: '2.0', id, method: 'ping' });

  it('aceita até o teto de pedidos no lote e recusa acima, com um erro só', async () => {
    const batch = Array.from({ length: MAX_BATCH + 1 }, (_, id) => ping(id));
    expect(await server.handle(batch.slice(1))).toHaveLength(MAX_BATCH);
    const r = (await server.handle(batch)) as JsonRpcResponse;
    expect(r).toMatchObject({ id: null, error: { code: -32600 } });
    expect(r.error?.message).toContain(`o máximo é ${MAX_BATCH}`);
  });

  it('para de ler o corpo no limite', async () => {
    const chunk = new Uint8Array(16 * 1024).fill(32);
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 1000) controller.close();
        else controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const init = { method: 'POST', body, duplex: 'half' } as RequestInit;
    const res = await handleMcpHttp(new Request('https://worker.example/mcp', init), server);
    expect(res.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(10);
  });

  it('recusa pelo Content-Length sem ler nada', async () => {
    const request = new Request('https://worker.example/mcp', {
      method: 'POST',
      headers: { 'content-length': String(MAX_BODY_BYTES + 1) },
      body: '{}',
    });
    expect((await handleMcpHttp(request, server)).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  });

  it('lê inteiro o texto com acento partido entre dois pedaços', async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 'é', method: 'ping' })
    );
    const cut = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    const init = { method: 'POST', body, duplex: 'half' } as RequestInit;
    const res = await handleMcpHttp(new Request('https://worker.example/mcp', init), server);
    expect(await res.json()).toMatchObject({ id: 'é' });
  });

  it('POST sem corpo vira erro de parse', async () => {
    const res = await handleMcpHttp(
      new Request('https://worker.example/mcp', { method: 'POST' }),
      server
    );
    expect(await res.json()).toMatchObject({ error: { code: -32700 } });
  });
});

describe('siteDataSource, servidor que não responde', () => {
  afterEach(() => vi.useRealTimers());

  it('desiste no prazo, diz isso e tenta de novo na chamada seguinte', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const hang = (() => {
      calls += 1;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const data = siteDataSource('https://a/', { fetch: hang });
    const first = expect(data.incidents()).rejects.toThrow(
      'o site não respondeu em 10 s para incidents.json'
    );
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    await first;
    const again = expect(data.incidents()).rejects.toThrow('não respondeu');
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    await again;
    expect(calls).toBe(2);
  });

  it('manda ao fetch o sinal que aborta o pedido', async () => {
    let signal: AbortSignal | null | undefined;
    const spy = (async (_url: URL, init?: RequestInit) => {
      signal = init?.signal;
      return new Response(JSON.stringify(STATUS));
    }) as unknown as typeof fetch;
    await siteDataSource('https://a/', { fetch: spy }).status();
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it('com a rede fora, diz o código do erro', async () => {
    const offline = (async () => {
      const cause = Object.assign(new Error('getaddrinfo ENOTFOUND a'), { code: 'ENOTFOUND' });
      throw new TypeError('fetch failed', { cause });
    }) as unknown as typeof fetch;
    await expect(siteDataSource('https://a/', { fetch: offline }).status()).rejects.toThrow(
      'sem conexão com a para status.json (ENOTFOUND)'
    );
  });
});

describe('siteDataSource', () => {
  it('chamadas juntas usam um download só, e uma falha não fica guardada', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      return calls === 1 ? new Response('', { status: 503 }) : new Response(JSON.stringify(STATUS));
    }) as unknown as typeof fetch;
    const data = siteDataSource('https://a/', { fetch: flaky });
    await expect(data.status()).rejects.toThrow('HTTP 503');
    await Promise.all([data.status(), data.status(), data.status()]);
    expect(calls).toBe(2);
  });

  it('mantém a publicação quando só o conteúdo da NT vem fora do formato', async () => {
    const item = { title: 'NT', source: 'x', category: 'technical-note', documents: ['BPe'] };
    const body = {
      updatedAt: 'x',
      items: [{ ...item, firstSeenAt: 'x', note: { impact: 'tax' }, rollout: 'x' }],
    };
    const odd = (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
    const [read] = (await siteDataSource('https://a/', { fetch: odd }).news()).items;
    expect(read).toMatchObject({ title: 'NT' });
    expect(read).not.toHaveProperty('note');
    expect(read).not.toHaveProperty('rollout');
  });

  it('manda a senha do endereço no cabeçalho, sem mostrá-la na resposta', async () => {
    let asked = '';
    let sent: RequestInit['headers'];
    const spy = (async (url: URL, init?: RequestInit) => {
      asked = String(url);
      sent = init?.headers;
      return new Response(JSON.stringify(STATUS));
    }) as unknown as typeof fetch;
    const data = siteDataSource('https://ana:s%C3%A9nha@monitor.example/m', { fetch: spy });
    await data.status();
    expect(asked).toBe('https://monitor.example/m/data/status.json');
    expect(sent).toMatchObject({
      authorization: `Basic ${Buffer.from('ana:sénha').toString('base64')}`,
    });
    expect(data.siteUrl).toBe('https://monitor.example/m/');
  });

  it('uma página HTML no lugar do JSON vira um erro que diz isso', async () => {
    const html = (async () => new Response('<!doctype html>')) as unknown as typeof fetch;
    await expect(siteDataSource('https://a/', { fetch: html }).status()).rejects.toThrow(
      'o site não respondeu com um JSON em status.json'
    );
  });

  it('lê data/status.json do site e guarda por um minuto', async () => {
    const urls: string[] = [];
    let now = 0;
    const fetchImpl = (async (url: URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify(STATUS));
    }) as unknown as typeof fetch;
    const data = siteDataSource('https://monitor.example', { fetch: fetchImpl, now: () => now });
    expect((await data.status()).services).toHaveLength(5);
    await data.status();
    now = 61_000;
    await data.status();
    expect(urls).toEqual([
      'https://monitor.example/data/status.json',
      'https://monitor.example/data/status.json',
    ]);
  });

  it('descarta serviço fora do formato e falha com HTTP de erro', async () => {
    const bad = (async () =>
      new Response(
        JSON.stringify({ generatedAt: 'x', services: [STATUS.services[0], { id: 1 }] })
      )) as unknown as typeof fetch;
    expect((await siteDataSource('https://a/', { fetch: bad }).status()).services).toHaveLength(1);
    const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    await expect(siteDataSource('https://a/', { fetch: down }).news()).rejects.toThrow('HTTP 503');
  });
});
