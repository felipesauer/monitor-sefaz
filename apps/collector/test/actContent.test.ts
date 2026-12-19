import { describe, expect, it } from 'vitest';
import { IMAGE_ONLY, readActContent } from '../src/actContent.js';

describe('readActContent', () => {
  it('lê as datas do ato que só altera alíneas, sem nomear o BP-e', () => {
    const text =
      'passa a vigorar com as seguintes alterações: VI - ... a) semiurbano ou metropolitano de ' +
      'passageiros: 1º de março de 2027; b) aéreo de passageiros: 1º de março de 2027; e ' +
      'https://www.in.gov.br/ato XI - Nota Fiscal Eletrônica do Gás - NFGas, modelo 76: 1º de janeiro de 2027;';
    expect(readActContent(text).deadlines).toEqual([
      { what: 'semiurbano ou metropolitano de passageiros', date: '2027-03-01' },
      { what: 'aéreo de passageiros', date: '2027-03-01' },
    ]);
  });

  it('PDF sem texto (imagem) não vira "não trata do BP-e"', () => {
    expect(readActContent(' 1 ')).toMatchObject({ aboutBpe: true, excerpts: [IMAGE_ONLY] });
  });

  it('lê a data do cabeçalho, e não a da lei que ele cita', () => {
    const text =
      'ATO TÉCNICO CONJUNTO RFB/CGIBS Nº 14, DE 4 DE NOVEMBRO DE 2026 tendo em vista a Lei ' +
      'Complementar nº 214, de 16 de janeiro de 2025. VI - Bilhete de Passagem Eletrônico - BP-e, modelo 63;';
    expect(readActContent(text)).toEqual({
      aboutBpe: true,
      excerpts: [],
      deadlines: [],
      date: '2026-11-04',
    });
  });

  it('separa os artigos que tratam do BP-e e ignora os outros', () => {
    const text =
      'Art. 44. A emissão do CT-e é obrigatória. Seção II Da Emissão Art. 71. O BP-e deverá ser ' +
      'emitido antes do início do transporte. Art. 72. Deverá ser emitido um BP- e por passageiro.';
    expect(readActContent(text)).toEqual({
      aboutBpe: true,
      date: null,
      deadlines: [],
      excerpts: [
        'Art. 71. O BP-e deverá ser emitido antes do início do transporte.',
        'Art. 72. Deverá ser emitido um BP-e por passageiro.',
      ],
    });
  });
});
