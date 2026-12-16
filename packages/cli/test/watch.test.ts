import { describe, expect, it } from 'vitest';
import {
  EXIT_ERROR,
  EXIT_OK,
  EXIT_PROBLEM,
  describeChanges,
  docKey,
  parseArgs,
  run,
  type StatusSnapshot,
} from '../src/index.js';
import { SNAPSHOT, makeIO } from './helpers.js';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 15, 16, minutes)).toISOString();

function snap(minutes: number, cteState: 'OPERATIONAL' | 'DOWN'): StatusSnapshot {
  return {
    generatedAt: at(minutes),
    services: SNAPSHOT.services.map((s) =>
      s.document === 'CTe' ? { ...s, state: cteState } : { ...s, state: 'OPERATIONAL' as const }
    ),
  };
}

/** Fetch que devolve uma leitura por chamada (a última se repete); `'fail'` simula falha. */
function sequenceFetch(steps: Array<StatusSnapshot | 'fail'>) {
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
function watchIO(fetchImpl: typeof fetch) {
  const base = makeIO(fetchImpl);
  let clock = 0;
  const slept: number[] = [];
  base.io.now = () => clock;
  base.io.sleep = async (ms) => {
    slept.push(ms);
    clock += ms;
  };
  return { ...base, slept };
}

describe('watch', () => {
  it('repete a leitura e sai com 2 quando o documento cai, imprimindo só a mudança', async () => {
    const { fetchImpl, calls } = sequenceFetch([
      snap(0, 'OPERATIONAL'),
      snap(0, 'OPERATIONAL'),
      snap(5, 'DOWN'),
    ]);
    const { io, out, slept } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT', '--doc', 'cte'], io)).toBe(EXIT_PROBLEM);
    expect(calls.count).toBe(3);
    expect(slept).toEqual([60_000, 60_000]);
    expect(out[0]).toMatch(/CT-e\s+Operacional/);
    expect(out[0]).not.toContain('NF-e');
    expect(out[1]).toBe(
      'SEFAZ-MT CT-e: Operacional → Indisponível (cStat 108) · atualizado às 13:05 (Brasília)'
    );
    expect(out).toHaveLength(2);
  });

  it('sai com 2 já na primeira leitura se o documento estiver fora', async () => {
    const { fetchImpl, calls } = sequenceFetch([snap(0, 'DOWN')]);
    const { io } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT'], io)).toBe(EXIT_PROBLEM);
    expect(calls.count).toBe(1);
  });

  it('com --until-ok, espera voltar ao normal e sai com 0', async () => {
    const { fetchImpl } = sequenceFetch([snap(0, 'DOWN'), snap(5, 'OPERATIONAL')]);
    const { io, out } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok', '--interval', '30'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).toContain('SEFAZ-MT CT-e: Indisponível → Operacional');
    expect(out.at(-1)).toBe('SEFAZ-MT: tudo normal.');
  });

  it('--max-wait encerra: 0 vigiando sem queda, 2 esperando o que não voltou', async () => {
    const ok = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--max-wait', '3'], ok.io)).toBe(EXIT_OK);
    expect(ok.slept).toEqual([60_000, 60_000, 60_000]);
    expect(ok.err.at(-1)).toBe('Tempo de espera (3 min) esgotado.');

    const down = watchIO(sequenceFetch([snap(0, 'DOWN')]).fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok', '--max-wait=2'], down.io)).toBe(EXIT_PROBLEM);
  });

  it('aguenta falhas passageiras e desiste com 1 depois de 3 seguidas', async () => {
    const recovers = watchIO(
      sequenceFetch(['fail', snap(0, 'OPERATIONAL'), 'fail', 'fail', snap(5, 'DOWN')]).fetchImpl
    );
    expect(await run(['watch', 'MT'], recovers.io)).toBe(EXIT_PROBLEM);
    expect(recovers.err.filter((l) => l.includes('sem rede'))).toHaveLength(3);

    const gives = watchIO(sequenceFetch(['fail']).fetchImpl);
    expect(await run(['watch', 'MT'], gives.io)).toBe(EXIT_ERROR);
    expect(gives.err.at(-1)).toContain('(3/3)');
  });

  it('recusa intervalo curto demais e --json', async () => {
    const { io, err } = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--interval', '10'], io)).toBe(EXIT_ERROR);
    expect(err.pop()).toContain('--interval mínimo é 30 s');
    expect(await run(['watch', 'MT', '--json'], io)).toBe(EXIT_ERROR);
  });
});

describe('describeChanges', () => {
  it('lista só os serviços que mudaram de estado', () => {
    const lines = describeChanges(snap(0, 'OPERATIONAL').services, snap(5, 'DOWN').services);
    expect(lines).toEqual(['SEFAZ-MT CT-e: Operacional → Indisponível (cStat 108)']);
    expect(describeChanges(snap(0, 'DOWN').services, snap(5, 'DOWN').services)).toEqual([]);
  });
});

describe('--doc', () => {
  it('aceita o documento com ou sem hífen, em qualquer caixa', () => {
    expect(docKey('nfe')).toBe('NFe');
    expect(docKey('NF-e')).toBe('NFe');
    expect(docKey('mdf-e')).toBe('MDFe');
    expect(docKey('rps')).toBeNull();
  });

  it('filtra o status e recusa documento desconhecido', async () => {
    const ok = makeIO(sequenceFetch([SNAPSHOT]).fetchImpl);
    expect(await run(['status', 'MT', '--doc', 'NF-e'], ok.io)).toBe(EXIT_OK);
    expect(ok.out.join('\n')).not.toContain('CT-e');

    const bad = makeIO(sequenceFetch([SNAPSHOT]).fetchImpl);
    expect(await run(['status', 'MT', '--doc', 'rps'], bad.io)).toBe(EXIT_ERROR);
    expect(bad.err.join('\n')).toContain('Documento inválido: rps');
  });

  it('parseArgs lê os números do watch e recusa valores inválidos', () => {
    expect(parseArgs(['watch', '--interval=90', '--max-wait', '15'])).toMatchObject({
      intervalS: 90,
      maxWaitMin: 15,
    });
    expect(parseArgs(['watch', '--interval', 'x'])).toBe(
      '--interval precisa de um número maior que zero'
    );
    expect(parseArgs(['watch', '--doc'])).toBe('faltou o documento depois de --doc');
  });
});
