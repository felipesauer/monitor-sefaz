import { describe, expect, it, vi } from 'vitest';
import {
  encodeKvRound,
  KV_ROUND_KEY,
  statusSnapshotSchema,
  summarySchema,
} from '@monitor-sefaz/contracts';
import worker, { type Env } from '../src/index.js';
import { siteUrlOf } from '../src/mcp.js';

const status = statusSnapshotSchema.parse({
  environment: 'production',
  generatedAt: '2026-12-12T12:00:00.000Z',
  services: [
    {
      id: 'NFe:MT',
      document: 'NFe',
      uf: 'MT',
      authorizer: 'MT',
      environment: 'production',
      state: 'DOWN',
      cStat: 108,
      xMotivo: 'Serviço paralisado momentaneamente',
      latencyMs: 250,
      error: null,
      checkedAt: '2026-12-12T12:00:00.000Z',
    },
  ],
});

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: '2026-12-12T12:00:00.000Z',
  total: 1,
  operational: 0,
  failing: 1,
  availability: 0,
  avgLatencyMs: 250,
  byDocument: [],
  byAuthorizer: [],
});

function envWithRound(): Env {
  const raw = encodeKvRound(summary, status, '{}');
  const get = vi.fn(async (key: string) => (key === KV_ROUND_KEY ? raw : null));
  return { HISTORY: { get } as unknown as KVNamespace, GITHUB_REPOSITORY: 'dono/repo' };
}

function mcpPost(body: unknown, env: Env): Promise<Response> {
  return worker.fetch(
    new Request('https://worker.example/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env
  );
}

describe('Worker /mcp', () => {
  it('responde ao initialize', async () => {
    const res = await mcpPost(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      envWithRound()
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { serverInfo: { name: string } } };
    expect(body.result.serverInfo.name).toBe('monitor-sefaz');
  });

  it('responde ao status com a rodada do KV, sem ir ao site', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await mcpPost(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_sefaz_status', arguments: { uf: 'MT' } },
      },
      envWithRound()
    );
    const body = (await res.json()) as { result: { content: { text: string }[] } };
    expect(body.result.content[0]?.text).toContain(
      '- NF-e: Indisponível (autorizador MT, cStat 108: Serviço paralisado momentaneamente)'
    );
    expect(body.result.content[0]?.text).toContain('https://dono.github.io/repo/sefaz-mt/');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('com o KV fora do ar, o status vem do site', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify(status)));
    const get = vi.fn(async () => Promise.reject(new Error('KV fora do ar')));
    const res = await mcpPost(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_sefaz_status', arguments: { uf: 'MT' } },
      },
      { HISTORY: { get } as unknown as KVNamespace, GITHUB_REPOSITORY: 'dono/kv-fora' }
    );
    const body = (await res.json()) as { result: { content: { text: string }[] } };
    expect(body.result.content[0]?.text).toContain('- NF-e: Indisponível');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('https://dono.github.io/kv-fora/');
    vi.restoreAllMocks();
  });

  it('busca a adesão municipal no mesmo JSON público do site', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            v: 1,
            listDate: '2026-12-14',
            checkedAt: '2026-12-15T12:00:00Z',
            sourceUrl: 'https://www.gov.br/nfse/lista.xlsx',
            ufs: {
              PI: [['Bom Jesus', 'issuer', '2026-12-01']],
              RN: [['Bom Jesus', 'active', null]],
            },
          })
        )
    );
    try {
      const res = await mcpPost(
        {
          jsonrpc: '2.0',
          id: 7,
          method: 'tools/call',
          params: { name: 'find_nfse_municipality', arguments: { name: 'bom jesus' } },
        },
        { ...envWithRound(), GITHUB_REPOSITORY: 'dono/municipios' }
      );
      const body = (await res.json()) as { result: { structuredContent: unknown } };
      expect(body.result.structuredContent).toMatchObject({
        listDate: '2026-12-14',
        matches: [expect.objectContaining({ uf: 'PI' }), expect.objectContaining({ uf: 'RN' })],
      });
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
        'https://dono.github.io/municipios/data/nfse-municipalities.json'
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('devolve 202 para notificação e 405 para GET', async () => {
    const env = envWithRound();
    expect(
      (await mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' }, env)).status
    ).toBe(202);
    const get = await worker.fetch(new Request('https://worker.example/mcp'), env);
    expect(get.status).toBe(405);
  });

  it('manda o navegador para a seção do MCP na aba Integrações', async () => {
    const res = await worker.fetch(
      new Request('https://worker.example/mcp', {
        headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      }),
      envWithRound()
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://dono.github.io/repo/integracoes/#ia');
  });

  it('o GET de um cliente MCP, pedindo o stream SSE, continua com 405', async () => {
    const res = await worker.fetch(
      new Request('https://worker.example/mcp', {
        headers: { accept: 'text/event-stream, text/html' },
      }),
      envWithRound()
    );
    expect(res.status).toBe(405);
  });

  it('redireciona para o SITE_URL configurado, mesmo sem a barra no fim', async () => {
    const res = await worker.fetch(
      new Request('https://worker.example/mcp', { headers: { accept: 'text/html' } }),
      { ...envWithRound(), SITE_URL: 'https://meu.site' }
    );
    expect(res.headers.get('location')).toBe('https://meu.site/integracoes/#ia');
  });

  it('responde ao preflight com os cabeçalhos do MCP', async () => {
    const res = await worker.fetch(
      new Request('https://worker.example/mcp', { method: 'OPTIONS' }),
      envWithRound()
    );
    expect(res.headers.get('access-control-allow-headers')).toContain('Mcp-Protocol-Version');
  });
});

describe('siteUrlOf', () => {
  it('monta o endereço do Pages a partir do repositório', () => {
    expect(siteUrlOf({ GITHUB_REPOSITORY: 'felipesauer/monitor-sefaz' })).toBe(
      'https://felipesauer.github.io/monitor-sefaz/'
    );
    expect(siteUrlOf({ SITE_URL: 'https://meu.site/' })).toBe('https://meu.site/');
  });
});
