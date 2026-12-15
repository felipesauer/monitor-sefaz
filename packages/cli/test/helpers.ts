import type { RunIO, StatusSnapshot } from '../src/index.js';

export const SNAPSHOT: StatusSnapshot = {
  generatedAt: '2026-12-15T16:00:00.000Z',
  services: [
    { document: 'CTe', uf: 'MT', state: 'DOWN', cStat: 108, xMotivo: 'Serviço paralisado' },
    { document: 'NFe', uf: 'MT', state: 'OPERATIONAL', cStat: 107, xMotivo: 'Serviço em operação' },
    { document: 'NFCe', uf: 'MT', state: 'OPERATIONAL', cStat: 107, xMotivo: null },
    { document: 'NFe', uf: 'SP', state: 'OPERATIONAL', cStat: 107, xMotivo: null },
  ],
};

export function fakeFetch(body: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
}

export function makeIO(fetchImpl: typeof fetch) {
  const out: string[] = [];
  const err: string[] = [];
  const io: RunIO = {
    fetch: fetchImpl,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    color: false,
    version: '9.9.9',
  };
  return { io, out, err };
}
