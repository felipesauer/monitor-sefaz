import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Catalog, DocumentType, Environment, type UF } from '@monitor-sefaz/catalog';
import { ConsensusCollector } from '../../src/consensus/ConsensusCollector.js';
import { ServiceState } from '../../src/domain/types.js';
import type { CollectedStatus } from '../../src/availability/AvailabilityCollector.js';
import type { StatusCollectorLike } from '../../src/integranotas/HybridCollector.js';
import { AvailabilityCollector } from '../../src/availability/AvailabilityCollector.js';
import { IntegraNotasCollector } from '../../src/integranotas/IntegraNotasCollector.js';
import { IntegraNotasProvider } from '../../src/integranotas/IntegraNotasProvider.js';
import { SefaPrCollector } from '../../src/sefapr/SefaPrCollector.js';
import { SvrsCollector } from '../../src/svrs/SvrsCollector.js';
import { SvrsProvider } from '../../src/svrs/SvrsProvider.js';

function status(
  uf: UF,
  state: ServiceState,
  source: CollectedStatus['source'],
  latencyMs = 0,
  document = DocumentType.NFe,
  sourceCheckedAt?: string
): CollectedStatus {
  return { document, uf, authorizer: uf, state, cStat: null, latencyMs, source, sourceCheckedAt };
}

/** Collector que devolve uma lista fixa (ou lança, se `fail`). */
function fake(rows: CollectedStatus[], fail = false): StatusCollectorLike {
  return {
    collect: async () => {
      if (fail) throw new Error('fonte caiu');
      return rows;
    },
  };
}

describe('ConsensusCollector', () => {
  it('a fonte oficial vence o estado quando há divergência', async () => {
    const official = fake([status('SP', ServiceState.SlowDown, 'svrs')]);
    const third = fake([status('SP', ServiceState.Operational, 'integranotas')]);
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: official },
      { name: 'integranotas', official: false, collector: third },
    ]);

    const out = await consensus.collect();
    expect(out).toHaveLength(1);
    expect(out[0]!.state).toBe(ServiceState.SlowDown);
    expect(out[0]!.source).toBe('svrs');
  });

  it('a fonte não-oficial preenche serviços que a oficial não cobre', async () => {
    const official = fake([status('SP', ServiceState.Operational, 'svrs')]);
    const third = fake([
      status('SP', ServiceState.Down, 'integranotas'), // ignorado: oficial cobre SP
      status('AM', ServiceState.Operational, 'integranotas'), // usado: oficial não cobre AM
    ]);
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: official },
      { name: 'integranotas', official: false, collector: third },
    ]);

    const byUf = new Map((await consensus.collect()).map((s) => [s.uf, s]));
    expect(byUf.get('SP')!.source).toBe('svrs');
    expect(byUf.get('AM')!.source).toBe('integranotas');
    expect(byUf.size).toBe(2);
  });

  it('a primeira fonte oficial na ordem tem precedência sobre a segunda', async () => {
    const svrs = fake([status('RS', ServiceState.Down, 'svrs')]);
    const receita = fake([status('RS', ServiceState.Operational, 'availability')]);
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: svrs },
      { name: 'availability', official: true, collector: receita },
    ]);

    const out = await consensus.collect();
    expect(out[0]!.source).toBe('svrs');
    expect(out[0]!.state).toBe(ServiceState.Down);
  });

  it('herda a latência real medida quando a fonte vencedora reporta 0, preservando sourceCheckedAt', async () => {
    const official = fake([
      status('SP', ServiceState.Operational, 'svrs', 0, DocumentType.NFe, '17:33:53'), // SVRS não mede latência
    ]);
    const third = fake([status('SP', ServiceState.Operational, 'integranotas', 250)]);
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: official },
      { name: 'integranotas', official: false, collector: third },
    ]);

    const out = await consensus.collect();
    expect(out[0]!.source).toBe('svrs'); // estado é o oficial
    expect(out[0]!.latencyMs).toBe(250); // latência herdada da fonte que mediu
    expect(out[0]!.sourceCheckedAt).toBe('17:33:53'); // frescor do SVRS preservado na herança
  });

  it('uma fonte que lança não derruba as demais', async () => {
    const broken = fake([], true);
    const ok = fake([status('SP', ServiceState.Operational, 'integranotas')]);
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: broken },
      { name: 'integranotas', official: false, collector: ok },
    ]);

    const out = await consensus.collect();
    expect(out).toHaveLength(1);
    expect(out[0]!.source).toBe('integranotas');
  });

  it('uma leitura ERROR da oficial não vence a leitura conhecida de outra fonte', async () => {
    const consensus = new ConsensusCollector([
      {
        name: 'svrs',
        official: true,
        collector: fake([
          status('SP', ServiceState.Error, 'svrs'),
          status('AM', ServiceState.Error, 'svrs'),
        ]),
      },
      {
        name: 'integranotas',
        official: false,
        collector: fake([
          status('SP', ServiceState.Operational, 'integranotas', 80),
          status('AM', ServiceState.Error, 'integranotas', 80),
        ]),
      },
    ]);

    const byUf = new Map((await consensus.collect()).map((s) => [s.uf, s]));

    expect(byUf.get('SP')).toMatchObject({
      state: ServiceState.Operational,
      source: 'integranotas',
    });
    // Ninguém sabe: fica a da fonte de maior precedência.
    expect(byUf.get('AM')).toMatchObject({ state: ServiceState.Error, source: 'svrs' });
  });

  it('a página do SVRS num formato ilegível degrada a fonte e deixa a outra decidir', async () => {
    const page = (url: string): string =>
      readFileSync(
        new URL(
          `../fixtures/svrs/${/br\/(\w+)\//.exec(url)![1]!.toLowerCase()}-disponibilidade.html`,
          import.meta.url
        ),
        'latin1'
      )
        .replaceAll('#3c763d', '#198754')
        .replaceAll('WS com status normal', 'Situação A');
    // Sem limite de idade: a página guardada é de outro dia, e o teste é do formato.
    const svrs = new SvrsCollector(
      new SvrsProvider(async (url) => page(url)),
      undefined,
      undefined,
      Number.POSITIVE_INFINITY
    );
    const consensus = new ConsensusCollector([
      { name: 'svrs', official: true, collector: svrs },
      {
        name: 'integranotas',
        official: false,
        collector: fake([status('AC', ServiceState.Operational, 'integranotas')]),
      },
    ]);

    const { services, sources } = await consensus.collectWithDiagnostics();

    expect(sources[0]).toMatchObject({ collected: 0, expected: 216, degraded: true });
    const ac = services.find((s) => s.uf === 'AC' && s.document === DocumentType.NFe);
    expect(ac).toMatchObject({ state: ServiceState.Operational, source: 'integranotas' });
  });

  describe('collectWithDiagnostics (sinal de drift)', () => {
    it('traz o motivo da fonte que falhou inteira', async () => {
      const broken = { collect: () => Promise.reject(new Error('timeout')) };
      const consensus = new ConsensusCollector([
        { name: 'sefazms', official: true, collector: broken },
        { name: 'svrs', official: true, collector: fake([]) },
      ]);
      const { sources } = await consensus.collectWithDiagnostics();
      expect(sources[0]).toMatchObject({ collected: 0, degraded: true, error: 'timeout' });
      expect(sources[1]).not.toHaveProperty('error');
    });

    describe('com todas as buscas falhando', () => {
      const fail = async (): Promise<never> => Promise.reject(new Error('timeout'));
      const noWait = async () => {};
      const collectors: [string, StatusCollectorLike][] = [
        ['svrs', new SvrsCollector(new SvrsProvider(fail, noWait))],
        [
          'availability',
          new AvailabilityCollector({ supportedDocuments: () => [DocumentType.NFe], fetch: fail }),
        ],
        ['sefapr', SefaPrCollector.create(fail)],
        [
          'integranotas',
          new IntegraNotasCollector(new IntegraNotasProvider(fail, undefined, noWait)),
        ],
      ];

      it.each(collectors)('%s diz o motivo, uma vez só', async (name, collector) => {
        const consensus = new ConsensusCollector([{ name, official: true, collector }]);
        const { sources } = await consensus.collectWithDiagnostics();
        expect(sources[0]).toMatchObject({ collected: 0, error: 'timeout' });
      });
    });

    it('com parte das buscas falhando, diz os documentos de cada motivo', async () => {
      const html = readFileSync(
        new URL('../fixtures/svrs/nfe-disponibilidade.html', import.meta.url),
        'latin1'
      );
      let broken = true;
      const svrs = new SvrsCollector(
        new SvrsProvider(
          async (url) => {
            if (broken && /\/(Nfe|Cte)\//i.test(url)) throw new Error('timeout');
            if (broken && url.includes('/Bpe/')) throw new Error('HTTP 403');
            return html;
          },
          async () => {}
        )
      );
      const consensus = new ConsensusCollector([{ name: 'svrs', official: true, collector: svrs }]);
      const failed = await consensus.collectWithDiagnostics();
      expect(failed.sources[0]!.error).toBe('NFe, CTe: timeout; BPe: HTTP 403');
      broken = false;
      const recovered = await consensus.collectWithDiagnostics();
      expect(recovered.sources[0]).not.toHaveProperty('error');
    });

    // expected = 216 (8 docs × 27 UFs em produção). Com ratio 0.015, floor = 3:
    // uma fonte com 1 serviço fica degraded; com 3+ fica saudável. Assim testamos
    // os dois lados sem montar 100+ serviços à mão.
    const RATIO = 0.015;

    it('reporta cobertura por fonte e marca degraded abaixo do piso', async () => {
      // svrs traz só 1 serviço (degraded); integranotas traz 3 (saudável).
      const svrs = fake([status('SP', ServiceState.Operational, 'svrs')]);
      const third = fake([
        status('SP', ServiceState.Operational, 'integranotas'),
        status('AM', ServiceState.Operational, 'integranotas'),
        status('BA', ServiceState.Operational, 'integranotas'),
      ]);
      const consensus = new ConsensusCollector(
        [
          { name: 'svrs', official: true, collector: svrs },
          { name: 'integranotas', official: false, collector: third },
        ],
        new Catalog(),
        RATIO
      );

      const { services, sources } = await consensus.collectWithDiagnostics();
      // Os serviços continuam saindo como sempre (SP decidido pela oficial).
      expect(services.find((s) => s.uf === 'SP')!.source).toBe('svrs');

      const svrsHealth = sources.find((s) => s.source === 'svrs')!;
      expect(svrsHealth.collected).toBe(1);
      expect(svrsHealth.expected).toBe(216);
      expect(svrsHealth.degraded).toBe(true); // 1 < floor(216*0.015)=3 → drift

      const thirdHealth = sources.find((s) => s.source === 'integranotas')!;
      expect(thirdHealth.collected).toBe(3);
      expect(thirdHealth.degraded).toBe(false); // 3 ≥ 3 → saudável
    });

    it('piso padrão (75%) sobre 216 serviços: 162 é o mínimo; perder um documento inteiro degrada', async () => {
      // Um coletor que não declara seus documentos é medido sobre o catálogo
      // inteiro: 8 documentos × 27 UFs = 216, piso floor(216 × 0,75) = 162. Uma
      // fonte que traz 189 e perde uma página de 27 cai para 162, ainda no piso;
      // perdendo duas, cai para 135 e vira drift.
      const catalog = new Catalog();
      const all = catalog.listAll(Environment.Production);
      const take = (n: number): CollectedStatus[] =>
        all.slice(0, n).map((e) => ({
          document: e.document,
          uf: e.uf,
          authorizer: e.authorizer,
          state: ServiceState.Operational,
          cStat: null,
          latencyMs: 0,
          source: 'svrs' as const,
        }));
      const health = async (n: number): Promise<{ degraded: boolean; expected: number }> => {
        const consensus = new ConsensusCollector(
          [{ name: 'svrs', official: true, collector: fake(take(n)) }],
          catalog
        );
        const { sources } = await consensus.collectWithDiagnostics();
        return sources[0]!;
      };

      expect((await health(189)).expected).toBe(216);
      expect((await health(189)).degraded).toBe(false);
      expect((await health(162)).degraded).toBe(false); // floor(216 × 0,75)
      expect((await health(161)).degraded).toBe(true);
      expect((await health(189 - 54)).degraded).toBe(true); // perdeu dois documentos inteiros
    });

    it('uma fonte que lança fica com collected=0 e degraded=true', async () => {
      const broken = fake([], true);
      const ok = fake([
        status('SP', ServiceState.Operational, 'integranotas'),
        status('AM', ServiceState.Operational, 'integranotas'),
      ]);
      const consensus = new ConsensusCollector(
        [
          { name: 'svrs', official: true, collector: broken },
          { name: 'integranotas', official: false, collector: ok },
        ],
        new Catalog(),
        RATIO
      );

      const { sources } = await consensus.collectWithDiagnostics();
      const svrsHealth = sources.find((s) => s.source === 'svrs')!;
      expect(svrsHealth.collected).toBe(0);
      expect(svrsHealth.degraded).toBe(true);
      expect(svrsHealth.official).toBe(true);
    });

    describe('expected por fonte (supportedDocuments)', () => {
      const catalog = new Catalog();
      const RECEITA_DOCS = [
        DocumentType.NFe,
        DocumentType.NFCe,
        DocumentType.CTe,
        DocumentType.MDFe,
        DocumentType.DCe,
      ];
      const servicesOf = (documents: DocumentType[], n: number): CollectedStatus[] =>
        documents
          .flatMap((d) => catalog.list(d, Environment.Production))
          .slice(0, n)
          .map((e) => ({
            document: e.document,
            uf: e.uf,
            authorizer: e.authorizer,
            state: ServiceState.Operational,
            cStat: null,
            latencyMs: 0,
            source: 'availability' as const,
          }));
      const declaring = (
        documents: DocumentType[],
        rows: CollectedStatus[]
      ): StatusCollectorLike => ({
        collect: async () => rows,
        supportedDocuments: () => documents,
      });
      const healthOf = async (collector: StatusCollectorLike) => {
        const consensus = new ConsensusCollector(
          [{ name: 'availability', official: true, collector }],
          catalog
        );
        return (await consensus.collectWithDiagnostics()).sources[0]!;
      };

      it('mede a fonte só sobre os documentos que ela declara', async () => {
        const health = await healthOf(declaring([DocumentType.MDFe, DocumentType.DCe], []));
        expect(health.expected).toBe(54);
      });

      it('um documento que a fonte não cobre não a derruba abaixo do piso', async () => {
        // A Receita não publica o BP-e, a NFCom nem o NF3e. Com o catálogo inteiro
        // (216, piso 162), 120 serviços dela viravam drift falso; sobre os 135 que
        // ela cobre (piso 101), não.
        const health = await healthOf(declaring(RECEITA_DOCS, servicesOf(RECEITA_DOCS, 120)));
        expect(health).toMatchObject({ expected: 135, degraded: false });
        expect(health.coverage).toBeCloseTo(0.889, 3);
      });

      it('perder páginas inteiras continua sendo drift', async () => {
        // Sem as páginas da NF-e e da NFC-e: 135 − 54 = 81 < piso 101.
        const health = await healthOf(declaring(RECEITA_DOCS, servicesOf(RECEITA_DOCS, 81)));
        expect(health.degraded).toBe(true);
      });

      it('a fonte que cobre parte do documento é medida pelos serviços que declara', async () => {
        const partial: StatusCollectorLike = {
          collect: async () => servicesOf([DocumentType.BPe], 7),
          supportedDocuments: () => [DocumentType.BPe, DocumentType.NF3e],
          expectedServices: () => 9,
        };

        const health = await healthOf(partial);

        expect(health).toMatchObject({ expected: 9, collected: 7, degraded: false });
      });

      it('uma fonte de um serviço só, sem nada coletado, fica degradada', async () => {
        const single = (rows: CollectedStatus[]): StatusCollectorLike => ({
          collect: async () => rows,
          expectedServices: () => 1,
        });

        expect(await healthOf(single([]))).toMatchObject({ collected: 0, degraded: true });
        expect(await healthOf(single(servicesOf([DocumentType.BPe], 1)))).toMatchObject({
          collected: 1,
          degraded: false,
        });
      });

      it('documentos repetidos na declaração contam uma vez só', async () => {
        const health = await healthOf(declaring([DocumentType.MDFe, DocumentType.MDFe], []));
        expect(health.expected).toBe(27);
      });

      it('os coletores do consenso padrão declaram os seus documentos', async () => {
        const fail = async (): Promise<never> => {
          throw new Error('sem rede no teste');
        };
        const consensus = new ConsensusCollector(
          [
            {
              name: 'svrs',
              official: true,
              collector: new SvrsCollector(new SvrsProvider(fail, async () => {}), catalog),
            },
            {
              name: 'availability',
              official: true,
              collector: new AvailabilityCollector(
                {
                  supportedDocuments: () => [DocumentType.NFe, DocumentType.NFCe, DocumentType.CTe],
                  fetch: fail,
                },
                catalog
              ),
            },
            {
              name: 'integranotas',
              official: false,
              collector: new IntegraNotasCollector(
                new IntegraNotasProvider(
                  fail,
                  () => 0,
                  async () => {}
                ),
                catalog
              ),
            },
          ],
          catalog
        );
        const { sources } = await consensus.collectWithDiagnostics();
        const expected = Object.fromEntries(sources.map((s) => [s.source, s.expected]));
        // SVRS: os 8 documentos (216). Receita: NF-e, NFC-e e CT-e, mais MDF-e e
        // DC-e derivados (135). IntegraNotas: os 6 documentos da API, sem BP-e nem
        // NF3e (162).
        expect(expected).toEqual({ svrs: 216, availability: 135, integranotas: 162 });
      });
    });

    it('collect() continua devolvendo só os serviços (retrocompat)', async () => {
      const consensus = new ConsensusCollector([
        {
          name: 'svrs',
          official: true,
          collector: fake([status('SP', ServiceState.Operational, 'svrs')]),
        },
      ]);
      const out = await consensus.collect();
      expect(Array.isArray(out)).toBe(true);
      expect(out[0]!.uf).toBe('SP');
    });
  });
});
