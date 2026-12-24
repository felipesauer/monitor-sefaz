import { describe, expect, it } from 'vitest';
import { mapSefazMsState, SefazMsParser } from '../../src/sefazms/SefazMsParser.js';
import { ServiceState } from '../../src/domain/types.js';
import { loadFixture } from '../helpers/fixtures.js';
import { model, page } from './page.js';

const parser = new SefazMsParser();

describe('SefazMsParser', () => {
  it('lê o status de cada documento do quadro de produção da página real', () => {
    const statuses = parser.parse(loadFixture('sefazms-disponibilidade.html'));

    expect(statuses.map((s) => s.document).sort()).toEqual([
      'BPe',
      'CTe',
      'NF3e',
      'NFCe',
      'NFCom',
      'NFe',
    ]);
    expect(statuses.find((s) => s.document === 'BPe')).toEqual({
      document: 'BPe',
      state: ServiceState.Operational,
      checkedAt: '2026-12-21T15:14:05.3669007+00:00',
    });
  });

  it('não lê o quadro de homologação', () => {
    const statuses = parser.parse(
      page([model('BP-e (MS)', 'Verde')], [model('BP-e (MS)', 'Vermelho')])
    );

    expect(statuses).toEqual([
      expect.objectContaining({ document: 'BPe', state: ServiceState.Operational }),
    ]);
  });

  it('deixa sem leitura o documento sem status e ignora o CT-e OS e os modelos que não conhece', () => {
    const statuses = parser.parse(
      page([
        model('NF3-e (MS)', null),
        model('CT-e OS (MS)', 'Verde'),
        model('NFGas (MS)', 'Verde'),
        model('BP-e (MS)', 'Azul'),
      ])
    );

    expect(statuses.map((s) => [s.document, s.state])).toEqual([
      ['NF3e', null],
      ['BPe', null],
    ]);
  });

  it('uma página com quadros que não fecham não trava a leitura', () => {
    const payload = JSON.stringify('{"endpoint":'.repeat(50_000));
    const started = performance.now();
    expect(() => parser.parse(`self.__next_f.push([1,${payload}])`)).toThrow('quadro de produção');
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('lança quando a página não traz o quadro de produção', () => {
    expect(() => parser.parse('<html><div class="spinner s3"></div></html>')).toThrow(
      'sem o quadro de produção'
    );
    expect(() => parser.parse(page(null, [model('BP-e (MS)', 'Verde')]))).toThrow(
      'sem o quadro de produção'
    );
  });

  it('lança quando o quadro de produção não tem nenhum modelo conhecido', () => {
    expect(() => parser.parse(page([model('CT-e OS (MS)', 'Verde')]))).toThrow(
      'nenhum modelo conhecido'
    );
  });
});

describe('mapSefazMsState', () => {
  it('segue a legenda da página', () => {
    expect(mapSefazMsState('Verde')).toBe(ServiceState.Operational);
    expect(mapSefazMsState('Amarelo')).toBe(ServiceState.SlowDown);
    expect(mapSefazMsState('Vermelho')).toBe(ServiceState.Down);
    expect(mapSefazMsState('Cinza')).toBeNull();
    expect(mapSefazMsState(null)).toBeNull();
  });
});
