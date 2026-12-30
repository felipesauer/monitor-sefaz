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
import { NOW, SNAPSHOT, makeIO, sequenceFetch, watchIO, withService } from './helpers.js';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 15, 16, minutes)).toISOString();

function snap(minutes: number, cteState: 'OPERATIONAL' | 'DOWN'): StatusSnapshot {
  const change = cteState === 'DOWN' ? { state: cteState, cStat: 108 } : {};
  return withService('CTe:MT', change, at(minutes));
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
      'SEFAZ-MT CT-e: Operacional → Indisponível (cStat 108) · atualizado em 15/12/2026 às 13:05 (Brasília)'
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

  it('recusa intervalo curto ou longo demais', async () => {
    const { io, err } = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--interval', '10'], io)).toBe(EXIT_ERROR);
    expect(err.pop()).toContain('--interval mínimo é 30 s');
    expect(await run(['watch', 'MT', '--interval', '2592000'], io)).toBe(EXIT_ERROR);
    expect(err.pop()).toContain('--interval máximo é 86400 s');
  });
});

describe('watch --json', () => {
  it('escreve um JSON por linha: a primeira leitura e cada mudança', async () => {
    const steps = [snap(0, 'OPERATIONAL'), snap(0, 'OPERATIONAL'), snap(5, 'DOWN')];
    const { io, out, err } = watchIO(sequenceFetch(steps).fetchImpl);
    expect(await run(['watch', 'MT', '--doc', 'cte', '--json'], io)).toBe(EXIT_PROBLEM);
    expect(out.every((line) => !line.includes('\n'))).toBe(true);
    expect(out.map((line) => JSON.parse(line))).toEqual([
      {
        type: 'reading',
        generatedAt: at(0),
        services: [{ document: 'CTe', uf: 'MT', state: 'OPERATIONAL', cStat: 107, xMotivo: null }],
        unread: [],
      },
      {
        type: 'change',
        generatedAt: at(5),
        document: 'CTe',
        uf: 'MT',
        from: 'OPERATIONAL',
        to: 'DOWN',
        cStat: 108,
        xMotivo: null,
      },
    ]);
    expect(err[0]).toContain('Vigiando SEFAZ-MT CT-e');
  });

  it('com --until-ok, o fim da espera vai para o stderr', async () => {
    const { fetchImpl } = sequenceFetch([snap(0, 'DOWN'), snap(5, 'OPERATIONAL')]);
    const { io, out, err } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok', '--json'], io)).toBe(EXIT_OK);
    expect(out.map((line) => JSON.parse(line).type)).toEqual(['reading', 'change']);
    expect(err.at(-1)).toBe('SEFAZ-MT: tudo normal.');
  });

  it('o aviso de leitura velha vai uma vez para o stderr, já na primeira leitura', async () => {
    const old = snap(-60, 'OPERATIONAL');
    const { io, out, err } = watchIO(sequenceFetch([old, old, snap(1, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok', '--json'], io)).toBe(EXIT_OK);
    expect(err.filter((l) => l.includes('Atenção'))).toHaveLength(1);
    expect(out.map((line) => JSON.parse(line).type)).toEqual(['reading']);
  });
});

describe('watch sem leitura ou com leitura velha', () => {
  it('--until-ok não termina quando o serviço que caiu some da leitura', async () => {
    const { fetchImpl, calls } = sequenceFetch([
      snap(0, 'DOWN'),
      withService('CTe:MT', null, at(5)),
      snap(10, 'OPERATIONAL'),
    ]);
    const { io, out } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok'], io)).toBe(EXIT_OK);
    expect(calls.count).toBe(3);
    expect(out[1]).toContain('SEFAZ-MT CT-e: Indisponível → Sem dados');
    expect(out[2]).toContain('SEFAZ-MT CT-e: Sem dados → Operacional');
  });

  it('--until-ok também espera de volta o documento que sumiu da leitura', async () => {
    const bpe = (minutes: number, read: boolean): StatusSnapshot => {
      const all = snap(minutes, 'OPERATIONAL');
      const service = {
        document: 'BPe',
        uf: 'RJ',
        state: 'DOWN' as const,
        cStat: 109,
        xMotivo: null,
      };
      const others = all.services.filter((s) => s.document !== 'BPe' || s.uf !== 'RJ');
      return { ...all, services: read ? [...others, service] : others };
    };
    const { io } = watchIO(sequenceFetch([bpe(0, true), bpe(5, false)]).fetchImpl);
    expect(await run(['watch', 'RJ', '--until-ok', '--max-wait', '3'], io)).toBe(EXIT_PROBLEM);
  });

  it('--until-ok não aceita leitura de mais de 20 minutos, e avisa uma vez', async () => {
    const old = snap(-60, 'OPERATIONAL');
    const { fetchImpl, calls } = sequenceFetch([old, old, snap(1, 'OPERATIONAL')]);
    const { io, out } = watchIO(fetchImpl);
    expect(await run(['watch', 'MT', '--until-ok'], io)).toBe(EXIT_OK);
    expect(calls.count).toBe(3);
    expect(out.join('\n').match(/Atenção/g)).toHaveLength(1);
  });

  it('avisa no stderr quando a coleta para no meio da vigia, e não afirma que nada caiu', async () => {
    const { io, err } = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--max-wait', '30'], io)).toBe(EXIT_PROBLEM);
    expect(err.filter((l) => l.includes('Atenção'))).toHaveLength(1);
    expect(err.at(-1)).toContain('a coleta parou');
    expect(err.at(-1)).toContain('não é uma queda confirmada da SEFAZ');
  });

  it('sem --until-ok nem --max-wait, sai com 2 quando a leitura está ou fica velha', async () => {
    const staleCalls = sequenceFetch([snap(-60, 'OPERATIONAL')]);
    const alreadyStale = watchIO(staleCalls.fetchImpl);
    expect(await run(['watch', 'MT', '--doc', 'nfe'], alreadyStale.io)).toBe(EXIT_PROBLEM);
    expect(staleCalls.calls.count).toBe(1);
    expect(alreadyStale.err.at(-1)).toContain('a coleta parou');
    expect(alreadyStale.err.at(-1)).toContain('não é uma queda confirmada da SEFAZ');

    const turnsStale = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--doc', 'nfe'], turnsStale.io)).toBe(EXIT_PROBLEM);
    expect(turnsStale.slept.length).toBeGreaterThan(0);
    expect(turnsStale.slept.length).toBeLessThan(30);
    expect(turnsStale.err.at(-1)).toContain('a coleta parou');
  });

  it('vigiando, sai com 2 se o serviço some ou nunca teve leitura', async () => {
    const gone = watchIO(
      sequenceFetch([snap(0, 'OPERATIONAL'), withService('CTe:MT', null, at(5))]).fetchImpl
    );
    expect(await run(['watch', 'MT', '--doc', 'cte'], gone.io)).toBe(EXIT_PROBLEM);
    const never = watchIO(sequenceFetch([snap(0, 'OPERATIONAL')]).fetchImpl);
    expect(await run(['watch', 'MT', '--doc', 'nf3e'], never.io)).toBe(EXIT_PROBLEM);
    expect(never.out.join('\n')).toContain('Sem leitura de NF3e nesta UF.');
  });
});

describe('watch --max-wait', () => {
  it('espera até o fim e lê uma última vez, mesmo com o prazo menor que o intervalo', async () => {
    const { fetchImpl, calls } = sequenceFetch([snap(0, 'DOWN'), snap(1, 'OPERATIONAL')]);
    const { io, slept } = watchIO(fetchImpl);
    const args = ['watch', 'MT', '--until-ok', '--max-wait', '0.5'];
    expect(await run(args, io)).toBe(EXIT_OK);
    expect(slept).toEqual([30_000]);
    expect(calls.count).toBe(2);
  });

  it('o tempo gasto na leitura não encurta a espera', async () => {
    const { fetchImpl } = sequenceFetch([snap(0, 'DOWN')]);
    const base = watchIO(fetchImpl);
    const start = NOW;
    let clock = start;
    base.io.now = () => clock;
    base.io.sleep = async (ms) => {
      clock += ms;
    };
    base.io.fetch = (async (...args: Parameters<typeof fetch>) => {
      clock += 80;
      return fetchImpl(...args);
    }) as typeof fetch;
    expect(await run(['watch', 'MT', '--until-ok', '--max-wait', '1'], base.io)).toBe(EXIT_PROBLEM);
    expect(clock - start).toBeGreaterThanOrEqual(60_000);
  });

  it('sem nenhuma leitura até o prazo, sai com 1', async () => {
    const { io } = watchIO(sequenceFetch(['fail']).fetchImpl);
    expect(await run(['watch', 'MT', '--max-wait', '1'], io)).toBe(EXIT_ERROR);
  });
});

describe('describeChanges', () => {
  it('lista só os serviços que mudaram de estado', () => {
    const lines = describeChanges(snap(0, 'OPERATIONAL').services, snap(5, 'DOWN').services);
    expect(lines).toEqual(['SEFAZ-MT CT-e: Operacional → Indisponível (cStat 108)']);
    expect(describeChanges(snap(0, 'DOWN').services, snap(5, 'DOWN').services)).toEqual([]);
  });
});

describe('watch com várias UFs e vários documentos', () => {
  it('sai com 2 quando cai um serviço pedido, e ignora a queda do que não foi pedido', async () => {
    const other = withService('CTe:RJ', { state: 'DOWN', cStat: 108 });
    const { io, out, err } = watchIO(sequenceFetch([other, snap(5, 'DOWN')]).fetchImpl);
    expect(await run(['watch', 'SP', 'MT', '--doc', 'nfe,cte'], io)).toBe(EXIT_PROBLEM);
    expect(err[0]).toContain('Vigiando SEFAZ-SP e SEFAZ-MT (NF-e e CT-e), lendo a cada 60 s.');
    expect(out[0]).toContain('SEFAZ-SP');
    expect(out[0]).toContain('SEFAZ-MT');
    expect(out[1]).toContain('SEFAZ-MT CT-e: Operacional → Indisponível (cStat 108)');
  });

  it('com --until-ok, espera todas voltarem', async () => {
    const { fetchImpl, calls } = sequenceFetch([snap(0, 'DOWN'), snap(5, 'OPERATIONAL')]);
    const { io, out, err } = watchIO(fetchImpl);
    expect(await run(['watch', 'SP', 'MT', '--until-ok'], io)).toBe(EXIT_OK);
    expect(calls.count).toBe(2);
    expect(err[0]).toContain('Esperando SEFAZ-SP e SEFAZ-MT voltarem ao normal');
    expect(out[out.length - 1]).toBe('SEFAZ-SP e SEFAZ-MT: tudo normal.');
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

describe('--accept-contingency', () => {
  const contingency = withService('CTe:MT', { state: 'CONTINGENCY' }, at(0));
  const argv = ['MT', '--doc', 'cte'];

  it('sem ela, a contingência é problema; com ela, conta como no ar', async () => {
    const { fetchImpl } = sequenceFetch([contingency]);
    const { io, out } = watchIO(fetchImpl);
    expect(await run(['status', ...argv], io)).toBe(EXIT_PROBLEM);
    expect(await run(['status', ...argv, '--accept-contingency'], io)).toBe(EXIT_OK);
    expect(out[0]).toMatch(/CT-e\s+Contingência \(SVC-RS\)/);
    expect(out[1]).toBe(out[0]);
  });

  it('no watch --until-ok, a contingência encerra a espera', async () => {
    const steps = [snap(0, 'DOWN'), contingency, snap(5, 'OPERATIONAL')];
    const wait = ['watch', ...argv, '--until-ok'];
    const strict = watchIO(sequenceFetch(steps).fetchImpl);
    expect(await run(wait, strict.io)).toBe(EXIT_OK);
    expect(strict.slept).toHaveLength(2);

    const accepting = watchIO(sequenceFetch(steps).fetchImpl);
    expect(await run([...wait, '--accept-contingency'], accepting.io)).toBe(EXIT_OK);
    expect(accepting.slept).toHaveLength(1);
    expect(accepting.out.at(-1)).toBe('SEFAZ-MT CT-e: no ar, com contingência.');
  });

  it('a queda continua sendo problema', async () => {
    const { io } = watchIO(sequenceFetch([contingency, snap(5, 'DOWN')]).fetchImpl);
    expect(await run(['watch', ...argv, '--accept-contingency'], io)).toBe(EXIT_PROBLEM);
  });
});
