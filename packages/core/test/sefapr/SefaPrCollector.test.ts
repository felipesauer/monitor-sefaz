import { describe, expect, it } from 'vitest';
import { SefaPrCollector } from '../../src/sefapr/SefaPrCollector.js';
import { SefaPrProvider, type SefaPrFetcher } from '../../src/sefapr/SefaPrProvider.js';
import { ConsensusCollector } from '../../src/consensus/ConsensusCollector.js';
import { ServiceState } from '../../src/domain/types.js';
import { loadFixture } from '../helpers/fixtures.js';

const READ_AT = Date.parse('2026-12-17T20:17:00Z');

const fixtures: SefaPrFetcher = async (url) => {
  if (url.includes('document=BPE')) return loadFixture('sefapr-bpe.json');
  if (url.includes('document=NF3E')) return loadFixture('sefapr-nf3e.json');
  throw new Error(`url inesperada: ${url}`);
};

const collectorWith = (fetcher: SefaPrFetcher, now = READ_AT): SefaPrCollector =>
  new SefaPrCollector(new SefaPrProvider(fetcher), undefined, () => now);

describe('SefaPrCollector', () => {
  it('pede só produção, um documento por requisição', async () => {
    const urls: string[] = [];

    await collectorWith(async (url) => {
      urls.push(url);
      return fixtures(url);
    }).collect();

    expect(urls.sort()).toEqual([
      'https://monitornacionaldfe.com.br/api/status?document=BPE&environment=1',
      'https://monitornacionaldfe.com.br/api/status?document=NF3E&environment=1',
    ]);
  });

  it('preenche o BP-e dos autorizadores próprios e deixa o SVRS para a fonte dele', async () => {
    const services = await collectorWith(fixtures).collect();
    const bpe = services.filter((s) => s.document === 'BPe');

    expect(bpe.map((s) => s.uf).sort()).toEqual(['MG', 'MS', 'MT', 'PR', 'SP']);
    expect(bpe.find((s) => s.uf === 'SP')).toEqual({
      document: 'BPe',
      uf: 'SP',
      authorizer: 'SP',
      state: ServiceState.Operational,
      cStat: 107,
      latencyMs: 0,
      source: 'sefapr',
      sourceCheckedAt: '17:14:08',
    });
  });

  it('não herda o status de outro servidor quando o autorizador diverge do catálogo', async () => {
    const services = await collectorWith(fixtures).collect();
    const nf3e = services.filter((s) => s.document === 'NF3e');

    expect(nf3e.map((s) => s.uf).sort()).toEqual(['MG', 'PR']);
  });

  it('deixa de fora a leitura velha', async () => {
    const services = await collectorWith(fixtures, Date.parse('2026-12-17T20:30:00Z')).collect();

    expect(services.map((s) => `${s.document}:${s.uf}`).sort()).toEqual([
      'BPe:MG',
      'BPe:MS',
      'BPe:MT',
      'BPe:PR',
      'NF3e:MG',
      'NF3e:PR',
    ]);
  });

  it('um documento que falha não derruba o outro', async () => {
    const services = await collectorWith(async (url) => {
      if (url.includes('NF3E')) throw new Error('429 Too Many Requests');
      return fixtures(url);
    }).collect();

    expect(new Set(services.map((s) => s.document))).toEqual(new Set(['BPe']));
  });

  it('antes da primeira rodada, espera todos os autorizadores próprios do catálogo', () => {
    expect(collectorWith(fixtures).expectedServices()).toBe(9);
  });

  it('não conta como esperado o autorizador que a SEFA-PR não publica', async () => {
    const collector = collectorWith(fixtures);

    const services = await collector.collect();

    expect(services).toHaveLength(7);
    expect(collector.expectedServices()).toBe(7);
  });

  /** Troca o corpo da resposta, para simular uma mudança de formato da API. */
  const changed =
    (change: (authorizer: Record<string, unknown>) => Record<string, unknown> | null) =>
    async (url: string): Promise<string> => {
      const body = JSON.parse(await fixtures(url)) as { authorizers: Record<string, unknown>[] };
      const authorizers = body.authorizers.flatMap((a) => change(a) ?? []);
      return JSON.stringify({ ...body, authorizers });
    };

  it('um campo renomeado na API deixa a fonte degradada, e não 0 de 0', async () => {
    const collector = collectorWith(
      changed(({ authorizerId, ...rest }) => ({ ...rest, id: authorizerId }))
    );

    const { sources } = await new ConsensusCollector([
      { name: 'sefapr', official: true, collector },
    ]).collectWithDiagnostics();

    expect(sources[0]).toMatchObject({ collected: 0, expected: 9, degraded: true });
  });

  it('um autorizador que some da API continua esperado', async () => {
    const collector = collectorWith(changed((a) => (a.authorizerId === 'MG' ? a : null)));

    const services = await collector.collect();

    expect(services.map((s) => s.uf)).toEqual(['MG', 'MG']);
    expect(collector.expectedServices()).toBe(7);
  });

  it('volta a esperar o catálogo inteiro do documento que falhou', async () => {
    const collector = collectorWith(async (url) => {
      if (url.includes('NF3E')) throw new Error('429 Too Many Requests');
      return fixtures(url);
    });

    await collector.collect();

    expect(collector.expectedServices()).toBe(9);
  });
});
