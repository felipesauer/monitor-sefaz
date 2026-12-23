import { describe, it, expect } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import { AvailabilityCollector } from '../../src/availability/AvailabilityCollector.js';
import { ServiceState } from '../../src/domain/types.js';
import {
  AVAILABILITY_MAX_AGE_MS,
  AvailabilityParser,
  readCheckedAt,
  type AvailabilityRow,
} from '../../src/availability/AvailabilityParser.js';
import { loadFixture } from '../helpers/fixtures.js';

const loadAvailability = (name: string): string => loadFixture(`availability/${name}`);

/** Provider fake: NF-e com SP operacional, SVRS down, SVAN operacional. */
const fakeProvider = {
  supportedDocuments: () => [DocumentType.NFe],
  fetch: async (): Promise<AvailabilityRow[]> => [
    { authorizer: 'SP', state: ServiceState.Operational, tMedSeconds: null },
    { authorizer: 'SVRS', state: ServiceState.Down, tMedSeconds: null },
    { authorizer: 'SVAN', state: ServiceState.Operational, tMedSeconds: null },
  ],
};

/** Relógio fake: avança 50ms a cada leitura → mede 50ms de "fetch". */
function fakeClock(): () => number {
  let t = 0;
  return () => {
    const v = t;
    t += 50;
    return v;
  };
}

describe('AvailabilityCollector', () => {
  it('expande o status por-autorizador para os serviços por-UF', async () => {
    const collector = new AvailabilityCollector(fakeProvider as never, undefined, fakeClock());
    const collected = await collector.collect();

    // SP é autorizador próprio → operacional
    const sp = collected.find((s) => s.document === DocumentType.NFe && s.uf === 'SP');
    expect(sp?.state).toBe(ServiceState.Operational);
    expect(sp?.cStat).toBe(107);

    // AC delega a SVRS → down (cStat 109, não null, regressão do bug de captura)
    const ac = collected.find((s) => s.document === DocumentType.NFe && s.uf === 'AC');
    expect(ac?.authorizer).toBe('SVRS');
    expect(ac?.state).toBe(ServiceState.Down);
    expect(ac?.cStat).toBe(109);

    // MA delega a SVAN → operacional
    const ma = collected.find((s) => s.document === DocumentType.NFe && s.uf === 'MA');
    expect(ma?.authorizer).toBe('SVAN');
    expect(ma?.state).toBe(ServiceState.Operational);
  });

  it('dá ao CT-e de AP, PE e RR o estado da linha SVSP, não o do SVRS', async () => {
    const provider = {
      supportedDocuments: () => [DocumentType.CTe],
      fetch: async (): Promise<AvailabilityRow[]> => [
        { authorizer: 'SVRS', state: ServiceState.Operational, tMedSeconds: null },
        { authorizer: 'SVSP', state: ServiceState.Down, tMedSeconds: null },
      ],
    };
    const collected = await new AvailabilityCollector(
      provider as never,
      undefined,
      fakeClock()
    ).collect();
    const cte = (uf: string) =>
      collected.find((s) => s.document === DocumentType.CTe && s.uf === uf);

    for (const uf of ['AP', 'PE', 'RR']) {
      expect(cte(uf)?.authorizer, uf).toBe('SVSP');
      expect(cte(uf)?.state, uf).toBe(ServiceState.Down);
    }
    expect(cte('AC')?.state).toBe(ServiceState.Operational);
  });

  it('mapeia o cStat correto para cada estado (107/108/109)', async () => {
    const provider = {
      supportedDocuments: () => [DocumentType.NFe],
      fetch: async (): Promise<AvailabilityRow[]> => [
        { authorizer: 'SP', state: ServiceState.Operational, tMedSeconds: null },
        { authorizer: 'MG', state: ServiceState.SlowDown, tMedSeconds: null },
        { authorizer: 'PE', state: ServiceState.Down, tMedSeconds: null },
      ],
    };
    const collected = await new AvailabilityCollector(
      provider as never,
      undefined,
      fakeClock()
    ).collect();
    expect(collected.find((s) => s.uf === 'SP')?.cStat).toBe(107); // OPERATIONAL
    expect(collected.find((s) => s.uf === 'MG')?.cStat).toBe(108); // SLOWDOWN
    expect(collected.find((s) => s.uf === 'PE')?.cStat).toBe(109); // DOWN
  });

  it('reporta a latência medida do fetch (tempo de resposta da SEFAZ)', async () => {
    const collector = new AvailabilityCollector(fakeProvider as never, undefined, fakeClock());
    const collected = await collector.collect();
    const sp = collected.find((s) => s.uf === 'SP');
    expect(sp?.latencyMs).toBe(50);
  });

  it('deriva MDF-e e DC-e do estado do SVRS (centralizados)', async () => {
    const collector = new AvailabilityCollector(fakeProvider as never, undefined, fakeClock());
    const collected = await collector.collect();
    const mdfe = collected.filter((s) => s.document === DocumentType.MDFe);
    const dce = collected.filter((s) => s.document === DocumentType.DCe);
    expect(mdfe).toHaveLength(27);
    expect(dce).toHaveLength(27);
    expect(mdfe.every((s) => s.authorizer === 'SVRS' && s.state === ServiceState.Down)).toBe(true);
    expect(dce.every((s) => s.authorizer === 'SVRS' && s.state === ServiceState.Down)).toBe(true);
  });

  it('aquece a conexão antes de cronometrar, e a latência fica só com a busca (ADR-23)', async () => {
    let t = 0;
    const calls: string[] = [];
    const provider = {
      supportedDocuments: () => [DocumentType.NFe],
      warmUp: async () => {
        calls.push('warmUp');
        t += 2000;
      },
      fetch: async () => {
        calls.push('fetch');
        t += 90;
        return [{ authorizer: 'SP', state: ServiceState.Operational }];
      },
    };
    const collected = await new AvailabilityCollector(
      provider as never,
      undefined,
      () => t
    ).collect();
    expect(calls).toEqual(['warmUp', 'fetch']);
    expect(collected.find((s) => s.document === DocumentType.NFe && s.uf === 'SP')?.latencyMs).toBe(
      90
    );
  });
});

describe('página da Receita parada', () => {
  const html = loadAvailability('nfe-disponibilidade.html');
  const checkedAt = Date.parse('2026-06-02T15:39:32-03:00');
  const collectAt = (page: string, now: number) =>
    new AvailabilityCollector(
      {
        supportedDocuments: () => [DocumentType.NFe],
        fetch: async () => new AvailabilityParser(DocumentType.NFe).parse(page),
      },
      undefined,
      () => now
    ).collect();

  it('lê o dia e a hora da última verificação, também em latin-1', () => {
    const iso = new Date(checkedAt).toISOString();
    expect(readCheckedAt(html)).toBe(iso);
    expect(readCheckedAt(Buffer.from(html, 'utf8').toString('latin1'))).toBe(iso);
    expect(readCheckedAt(loadAvailability('cte-disponibilidade.html'))).toBe(
      '2026-06-02T18:39:56.000Z'
    );
    expect(readCheckedAt('<p>Última Verificação: 99/99/2026 15:39:32</p>')).toBeNull();
    expect(readCheckedAt('<p>sem data</p>')).toBeNull();
  });

  it('fica de fora depois do limite, nos documentos derivados também', async () => {
    const fresh = await collectAt(html, checkedAt + AVAILABILITY_MAX_AGE_MS);
    expect(fresh.some((s) => s.document === DocumentType.MDFe)).toBe(true);
    expect(fresh.every((s) => s.sourceCheckedAt === '15:39:32')).toBe(true);

    expect(await collectAt(html, checkedAt + AVAILABILITY_MAX_AGE_MS + 1_000)).toEqual([]);
    // Mesma hora, outro dia: a página traz o dia, então não engana.
    expect(await collectAt(html, checkedAt + 24 * 3_600_000)).toEqual([]);
  });

  it('sem data na página, a leitura segue valendo', async () => {
    const page = html.replace(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/, '');
    const out = await collectAt(page, checkedAt + 24 * 3_600_000);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0]).not.toHaveProperty('sourceCheckedAt');
  });
});
