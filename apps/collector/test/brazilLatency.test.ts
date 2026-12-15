import { describe, expect, it } from 'vitest';
import { describeComparison, fetchBrazilProbe } from '../src/brazilLatency.js';

const report = {
  measuredAt: '2026-12-15T17:00:00.000Z',
  colo: 'GRU',
  country: 'BR',
  hosts: {
    'b.gov.br:443': { tcpMs: 20, tlsMs: 40, outcome: 'ok' },
    'a.gov.br:443': { tcpMs: 30, tlsMs: 15, outcome: 'tls-error', detail: 'cert' },
    'c.gov.br:443': { tcpMs: null, tlsMs: null, outcome: 'timeout' },
  },
};

describe('brazilLatency', () => {
  it('resume e compara por host', () => {
    const lines = describeComparison(report, new Map([['b.gov.br:443', 250]]));
    expect(lines[0]).toContain('datacenter GRU, BR');
    expect(lines[0]).toContain('1 de 3 hosts com TLS completo, 1 com erro de TLS');
    expect(lines[1]).toBe('  a.gov.br:443: BR tcp 30 tls 15 (tls-error: cert) · Actions —');
    expect(lines[2]).toBe('  b.gov.br:443: BR tcp 20 tls 40 (ok) · Actions 250');
  });

  it('devolve null quando o Worker falha', async () => {
    const failing = (async () => new Response('x', { status: 404 })) as typeof fetch;
    expect(await fetchBrazilProbe('https://w.example/', 1000, failing)).toBeNull();
  });
});
