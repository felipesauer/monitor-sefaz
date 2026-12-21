import { describe, expect, it } from 'vitest';
import { SefazMsCollector, type SefazMsFetcher } from '../../src/sefazms/SefazMsCollector.js';
import { ServiceState } from '../../src/domain/types.js';
import { loadFixture } from '../helpers/fixtures.js';
import { model, page } from './page.js';

const READ_AT = Date.parse('2026-12-21T15:15:00Z');

const real: SefazMsFetcher = async () => loadFixture('sefazms-disponibilidade.html');

const collectorWith = (fetcher: SefazMsFetcher, now = READ_AT): SefazMsCollector =>
  new SefazMsCollector(fetcher, undefined, () => now);

describe('SefazMsCollector', () => {
  it('baixa a página uma vez por rodada', async () => {
    const urls: string[] = [];

    await collectorWith(async (url) => {
      urls.push(url);
      return real(url);
    }).collect();

    expect(urls).toEqual(['https://disponibilidade.sefaz.ms.gov.br/']);
  });

  it('preenche os documentos de MS com autorizador próprio, inclusive a NF3e', async () => {
    const services = await collectorWith(real).collect();

    expect(services.map((s) => s.document).sort()).toEqual([
      'BPe',
      'CTe',
      'NF3e',
      'NFCe',
      'NFCom',
      'NFe',
    ]);
    expect(services.find((s) => s.document === 'NF3e')).toEqual({
      document: 'NF3e',
      uf: 'MS',
      authorizer: 'MS',
      state: ServiceState.Operational,
      cStat: 107,
      latencyMs: 0,
      source: 'sefazms',
      sourceCheckedAt: '12:14:05',
    });
  });

  it('conta como esperados os 6 serviços de MS com autorizador próprio', () => {
    expect(collectorWith(real).expectedServices()).toBe(6);
  });

  it('leva a cor da página para o estado do serviço', async () => {
    const services = await collectorWith(async () =>
      page([model('BP-e (MS)', 'Vermelho'), model('NF3-e (MS)', 'Amarelo')])
    ).collect();

    expect(services.map((s) => [s.document, s.state, s.cStat])).toEqual([
      ['BPe', ServiceState.Down, 109],
      ['NF3e', ServiceState.SlowDown, 108],
    ]);
  });

  it('deixa de fora a leitura velha e a sem status', async () => {
    const services = await collectorWith(async () =>
      page([
        model('BP-e (MS)', 'Verde', '2026-12-21T14:59:00+00:00'),
        model('NF3-e (MS)', null),
        model('NF-e (MS)', 'Verde'),
      ])
    ).collect();

    expect(services.map((s) => s.document)).toEqual(['NFe']);
  });

  it('lança quando a página falha, para o consenso marcar a fonte', async () => {
    const failing = collectorWith(async () => {
      throw new Error('timeout of 15000ms exceeded');
    });

    await expect(failing.collect()).rejects.toThrow('timeout');
  });
});
