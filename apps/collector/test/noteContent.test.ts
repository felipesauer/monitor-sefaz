import { describe, expect, it } from 'vitest';
import { parseChanges, parseEvents, parseRules, readNoteContent } from '../src/noteContent.js';

const cell = (x: number, y: number, width: number, str: string) => ({ x, y, width, str });

/** Posições reais do cabeçalho da tabela, na NT 2026.004 do BP-e. */
const HEADER = [
  cell(73, 731, 24, 'Versão'),
  cell(199, 731, 89, 'Histórico de atualizações'),
  cell(392, 720, 49, 'Homologação'),
  cell(469, 720, 34, 'Produção'),
];

const CHANGES = [
  ...HEADER,
  cell(78, 697, 14, '1.00'),
  cell(111, 702, 4, '\uF0B7'),
  cell(129, 702, 230, 'Exceção nas regras para o ambiente de'),
  cell(129, 692, 44, 'homologação'),
  cell(78, 643, 14, '1.01'),
  cell(111, 648, 4, '\uF0B7'),
  cell(129, 648, 105, 'Criação do evento de embarque'),
  cell(111, 637, 4, '\uF0B7'),
  cell(129, 637, 105, 'Criação dos campos de valor'),
  cell(397, 643, 39, 'Implantada'),
  cell(123, 600, 200, 'Esta NT tem 2 datas'),
];

describe('parseChanges', () => {
  it('junta as linhas de cada mudança e para no fim da tabela', () => {
    expect(parseChanges([CHANGES])).toEqual([
      'Exceção nas regras para o ambiente de homologação',
      'Criação do evento de embarque',
      'Criação dos campos de valor',
    ]);
  });

  it('na tabela sem marcadores, cada versão é uma mudança, inclusive a última', () => {
    const page = [
      ...HEADER,
      cell(66, 705, 13, '1.00'),
      cell(99, 705, 209, 'Criação de campos'),
      cell(66, 687, 13, '1.00'),
      cell(99, 682, 82, 'Evento de Tributação do SN'),
      cell(66, 669, 13, '1.01'),
      cell(99, 666, 211, 'Ajusta datas de produção'),
    ];
    expect(parseChanges([page])).toEqual([
      'Criação de campos',
      'Evento de Tributação do SN',
      'Ajusta datas de produção',
    ]);
  });
});

describe('parseRules', () => {
  it('lê o cStat, e não o número da linha, com a mensagem inteira sem o modelo', () => {
    const page = [
      cell(34, 446, 16, '001'),
      cell(306, 446, 20, '1074'),
      cell(339, 446, 15, 'Rej.'),
      cell(374, 446, 180, 'Rejeição: BPe referenciado em Multa e Juros'),
      cell(374, 437, 150, 'inexistente na base de dados da SEFAZ'),
      cell(374, 428, 30, '[chBPe:'),
      cell(374, 418, 180, '999999999999'),
    ];
    expect(parseRules([page])).toEqual([
      {
        cStat: '1074',
        message: 'BPe referenciado em Multa e Juros inexistente na base de dados da SEFAZ',
      },
    ]);
  });
});

describe('parseEvents', () => {
  it('lê o nome e o código, uma vez cada', () => {
    const text =
      'o Evento de Confirmação do Embarque (tpEvento = 110130) e o “Evento de Tributação do ' +
      'Simples Nacional” (tpEvent = 412140). O Evento de Confirmação do Embarque (tpEvento = 110130)';
    expect(parseEvents(text)).toEqual([
      { code: '110130', name: 'Confirmação do Embarque' },
      { code: '412140', name: 'Tributação do Simples Nacional' },
    ]);
  });
});

describe('readNoteContent', () => {
  it('classifica só o que está escrito', () => {
    expect(readNoteContent([CHANGES], false).impact).toEqual(['event', 'layout']);
    expect(readNoteContent([CHANGES], true).impact).toEqual(['event', 'layout', 'tax']);
    expect(readNoteContent([[cell(71, 700, 90, 'Introdução')]], false)).toEqual({
      impact: [],
      changes: [],
      events: [],
      rules: [],
    });
  });
});
