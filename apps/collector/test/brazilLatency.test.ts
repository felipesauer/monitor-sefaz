import { describe, expect, it } from 'vitest';
import { describeComparison, fetchBrazilProbe, probeUrlFrom } from '../src/brazilLatency.js';

const report = {
  measuredAt: '2026-12-15T17:00:00.000Z',
  colo: 'GRU',
  country: 'BR',
  hosts: {
    'b.gov.br:443': { firstByteMs: 60, outcome: 'ok' },
    'a.gov.br:443': { firstByteMs: null, outcome: 'error', detail: 'cert' },
    'c.gov.br:443': { firstByteMs: 80, outcome: 'ok' },
  },
};

describe('brazilLatency', () => {
  it('resume e compara por host', () => {
    const lines = describeComparison(report, new Map([['b.gov.br:443', 250]]));
    expect(lines[0]).toBe(
      'Latência no Brasil (datacenter GRU, BR): 2 de 3 hosts responderam; mediana até o 1º byte ' +
        '80 ms. Nos 1 hosts medidos pelos dois: Brasil 60 ms até o 1º byte × Actions 250 ms só de TLS'
    );
    expect(lines[1]).toBe('  a.gov.br:443: BR — (error: cert) · Actions —');
    expect(lines[2]).toBe('  b.gov.br:443: BR 60 (ok) · Actions 250');
  });

  it('deriva a URL do Worker de teste', () => {
    expect(probeUrlFrom('https://monitor-sefaz.x.workers.dev')).toBe(
      'https://monitor-sefaz-probe.x.workers.dev'
    );
    expect(probeUrlFrom('https://a.example', 'https://p.example')).toBe('https://p.example');
    expect(probeUrlFrom(undefined)).toBeNull();
  });

  it('devolve null quando o Worker falha', async () => {
    const failing = (async () => new Response('x', { status: 404 })) as typeof fetch;
    const result = await fetchBrazilProbe('https://w.example/', 1000, failing);
    expect(result.report).toBeNull();
    expect(result).toMatchObject({
      reason: 'https://w.example/probe/latency respondeu HTTP 404 x',
    });
  });
});
