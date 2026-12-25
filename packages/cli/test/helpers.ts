import { UFS, type RunIO, type ServiceStatus, type StatusSnapshot } from '../src/index.js';

export const SNAPSHOT: StatusSnapshot = {
  generatedAt: '2026-12-15T16:00:00.000Z',
  services: [
    { document: 'CTe', uf: 'MT', state: 'DOWN', cStat: 108, xMotivo: 'Serviço paralisado' },
    { document: 'NFe', uf: 'MT', state: 'OPERATIONAL', cStat: 107, xMotivo: 'Serviço em operação' },
    { document: 'NFCe', uf: 'MT', state: 'OPERATIONAL', cStat: 107, xMotivo: null },
    { document: 'NFe', uf: 'SP', state: 'OPERATIONAL', cStat: 107, xMotivo: null },
  ],
};

/** Relógio dos testes: 2 minutos depois da leitura do `SNAPSHOT`. */
export const NOW = Date.parse('2026-12-15T16:02:00.000Z');

/** Leitura completa e no ar: os 8 documentos nas 27 UFs, menos a NF3e do MT, que não tem fonte. */
export const ALL_OK: StatusSnapshot = {
  generatedAt: SNAPSHOT.generatedAt,
  services: UFS.flatMap((uf) =>
    ['NFe', 'NFCe', 'CTe', 'MDFe', 'DCe', 'BPe', 'NFCom', 'NF3e']
      .filter((document) => `${document}:${uf}` !== 'NF3e:MT')
      .map((document) => ({
        document,
        uf,
        state: 'OPERATIONAL' as const,
        cStat: 107,
        xMotivo: null,
      }))
  ),
};

/** `ALL_OK` sem nenhuma leitura do BP-e. */
export const NO_BPE: StatusSnapshot = {
  ...ALL_OK,
  services: ALL_OK.services.filter((s) => s.document !== 'BPe'),
};

/** `ALL_OK` com um serviço trocado (`change`) ou fora da leitura (`null`). */
export function withService(
  id: string,
  change: Partial<ServiceStatus> | null,
  generatedAt = ALL_OK.generatedAt
): StatusSnapshot {
  return {
    generatedAt,
    services: ALL_OK.services.flatMap((s) => {
      if (`${s.document}:${s.uf}` !== id) return [s];
      return change ? [{ ...s, ...change }] : [];
    }),
  };
}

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
    now: () => NOW,
  };
  return { io, out, err };
}

/** Fetch que devolve uma leitura por chamada (a última se repete); `'fail'` simula falha. */
export function sequenceFetch(steps: readonly unknown[]) {
  let i = 0;
  const calls = { count: 0 };
  const fetchImpl = (async () => {
    const step = steps[Math.min(i, steps.length - 1)]!;
    i += 1;
    calls.count += 1;
    if (step === 'fail') throw new Error('sem rede');
    return new Response(JSON.stringify(step), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

/** IO com relógio falso: cada `sleep` avança o relógio, sem esperar de verdade. */
export function watchIO(fetchImpl: typeof fetch) {
  const base = makeIO(fetchImpl);
  let clock = NOW;
  const slept: number[] = [];
  base.io.now = () => clock;
  base.io.sleep = async (ms) => {
    slept.push(ms);
    clock += ms;
  };
  return { ...base, slept };
}
