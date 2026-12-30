import { describe, expect, it } from 'vitest';
import { renderOpenApi } from '../src/lib/openapi.js';

const SITE = 'https://exemplo.com.br/monitor/';

interface Doc {
  openapi: string;
  servers?: { url: string }[];
  paths: Record<string, { get: { responses: Record<string, unknown> } }>;
  components: { schemas: Record<string, { type?: string; required?: string[] }> };
}

describe('renderOpenApi', () => {
  const doc = JSON.parse(renderOpenApi('https://api.exemplo.workers.dev/', SITE)) as Doc;

  it('descreve as rotas que o Worker serve', () => {
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/badge/nfse.svg',
      '/badge/{documento}/{uf}.svg',
      '/badge/{uf}.svg',
      '/health',
      '/history',
      '/incidents',
      '/mcp',
      '/news',
      '/nfse',
      '/services/{id}/history',
      '/status',
      '/summary',
      '/uptime',
    ]);
  });

  it('aponta o servidor para /api/v1 do Worker, sem barra dobrada', () => {
    expect(doc.servers).toEqual([{ url: 'https://api.exemplo.workers.dev/api/v1' }]);
  });

  it('descreve o MCP na raiz do Worker, fora de /api/v1', () => {
    const mcp = doc.paths['/mcp'] as unknown as { servers?: { url: string }[]; post?: unknown };
    expect(mcp.servers).toEqual([{ url: 'https://api.exemplo.workers.dev' }]);
    expect(mcp.post).toBeDefined();
  });

  it('sem a URL do Worker, sai sem servers', () => {
    const bare = JSON.parse(renderOpenApi(undefined, SITE)) as Doc;
    expect(bare.servers).toBeUndefined();
  });

  it('os schemas vêm dos contratos, com os campos obrigatórios', () => {
    const { Summary, StatusSnapshot, CompactHistory } = doc.components.schemas;
    expect(Summary?.required).toEqual(
      expect.arrayContaining(['generatedAt', 'availability', 'byDocument'])
    );
    expect(StatusSnapshot?.required).toEqual(expect.arrayContaining(['generatedAt', 'services']));
    expect(CompactHistory?.required).toEqual(expect.arrayContaining(['segments', 'latency']));
  });

  it('toda referência aponta para um schema que existe', () => {
    const refs = [...JSON.stringify(doc).matchAll(/"#\/components\/schemas\/(\w+)"/g)].map(
      (m) => m[1]!
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(doc.components.schemas[ref], ref).toBeDefined();
  });
});
