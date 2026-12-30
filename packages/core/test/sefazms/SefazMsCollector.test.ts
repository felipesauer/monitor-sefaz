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

  describe('quando a página não responde', () => {
    const MINUTE = 60_000;
    /** Uma rodada boa às 12:15 e as seguintes com falha. */
    const afterGoodRead = async (html?: string) => {
      let now = READ_AT;
      let answer = async () => html ?? (await real(''));
      const collector = new SefazMsCollector(
        () => answer(),
        undefined,
        () => now
      );
      const first = await collector.collect();
      answer = async () => {
        throw new Error('timeout of 10000ms exceeded');
      };
      return {
        collector,
        first,
        failAt: (minutes: number) => {
          now = READ_AT + minutes * MINUTE;
          return collector.collect();
        },
        answerWith: (next: string) => {
          answer = async () => next;
        },
      };
    };

    it('vale a leitura anterior, com o horário dela e o motivo da falha', async () => {
      const { collector, first, failAt } = await afterGoodRead();
      expect(collector.lastError()).toBeUndefined();

      expect(await failAt(10)).toEqual(first);
      expect(collector.lastError()).toBe(
        `timeout of 10000ms exceeded; vale a leitura das ${first[0]!.sourceCheckedAt}`
      );
    });

    it('passados 15 minutos da conferência, a falha aparece', async () => {
      const { collector, failAt } = await afterGoodRead();
      await expect(failAt(15)).rejects.toThrow('timeout');
      expect(collector.lastError()).toBeUndefined();
    });

    it('vale também para a página sem o quadro, e a leitura boa seguinte limpa o erro', async () => {
      const { collector, first, failAt, answerWith } = await afterGoodRead();
      answerWith(page(null));
      expect(await failAt(5)).toEqual(first);
      expect(collector.lastError()).toMatch(/sem o quadro de produção/);

      answerWith(page([model('NF3-e (MS)', 'Vermelho')]));
      expect((await collector.collect()).map((s) => s.state)).toEqual([ServiceState.Down]);
      expect(collector.lastError()).toBeUndefined();
    });

    it('não estende uma leitura com horário no futuro', async () => {
      const { failAt } = await afterGoodRead(
        page([model('NF3-e (MS)', 'Verde', '2026-12-21T18:00:00+00:00')])
      );
      await expect(failAt(5)).rejects.toThrow('timeout');
    });
  });
});
