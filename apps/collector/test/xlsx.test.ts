import { describe, expect, it } from 'vitest';
import { readXlsxTable } from '../src/xlsx.js';
import { sheetFiles, xlsx, zip } from './helpers/xlsx.js';

const isHeader = (cells: readonly string[]) => cells.includes('Nome');
const sheet = (data: string) => ({
  name: 'xl/worksheets/sheet1.xml',
  content: `<worksheet><sheetData>${data}</sheetData></worksheet>`,
});

describe('readXlsxTable', () => {
  it('lê os textos compartilhados, com acento e entidade, e as células vazias', () => {
    const rows = [
      ['UF', 'Nome'],
      ['SP', "São João & D'Oeste <1>"],
      ['', 'Sem UF'],
    ];
    expect(readXlsxTable(xlsx(rows), isHeader)).toEqual(rows);
  });

  it('lê texto direto na célula, número, texto em pedaços e coluna pulada', () => {
    const file = zip([
      sheet(
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Nome</t></is></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><r><t>Bom </t></r><r><t>Jesus</t></r></is></c>' +
          '<c r="D2"><v>45975</v></c><c><v>7</v></c></row>'
      ),
    ]);
    expect(readXlsxTable(file, isHeader)).toEqual([['Nome'], ['Bom Jesus', '', '', '45975', '7']]);
  });

  it('pula a aba sem o cabeçalho pedido e devolve null se nenhuma tiver', () => {
    const cover = sheet('<row r="1"><c r="A1"><v>1</v></c></row>');
    const [data, strings] = sheetFiles([['Nome'], ['Ipê']], 'sheet2');
    expect(readXlsxTable(zip([cover, data!, strings!]), isHeader)).toEqual([['Nome'], ['Ipê']]);
    expect(readXlsxTable(zip([cover]), isHeader)).toBeNull();
  });

  it('recusa o que não é ZIP ou está cortado', () => {
    expect(() => readXlsxTable(Buffer.from('<html>manutenção</html>'), isHeader)).toThrow('ZIP');
    const whole = xlsx([['Nome'], ['Ipê']]);
    expect(() => readXlsxTable(whole.subarray(0, whole.length - 30), isHeader)).toThrow('ZIP');
    expect(() => readXlsxTable(zip([sheet('<row r="1"><c r="A1">')]), isHeader)).toThrow('cortado');
  });

  it('recusa a bomba de descompressão, diga ela o tamanho verdadeiro ou não', () => {
    const limits = { maxInflatedBytes: 100_000, maxRows: 100 };
    const bomb = sheet(' '.repeat(5_000_000));
    expect(zip([bomb]).length).toBeLessThan(10_000);
    expect(() => readXlsxTable(zip([bomb]), isHeader, limits)).toThrow('teto de tamanho');
    expect(() =>
      readXlsxTable(zip([{ ...bomb, declaredSize: 1_000 }]), isHeader, limits)
    ).toThrow();
  });

  it('soma as partes no teto e limita as linhas', () => {
    const [data, strings] = sheetFiles([['Nome'], ...Array.from({ length: 50 }, () => ['Ipê'])]);
    const files = zip([data!, strings!]);
    const size = data!.content.length + Buffer.byteLength(strings!.content);
    expect(readXlsxTable(files, isHeader, { maxInflatedBytes: size, maxRows: 50 })).toHaveLength(
      51
    );
    expect(() =>
      readXlsxTable(files, isHeader, { maxInflatedBytes: size - 1, maxRows: 50 })
    ).toThrow('teto de tamanho');
    expect(() => readXlsxTable(files, isHeader, { maxInflatedBytes: size, maxRows: 49 })).toThrow(
      'mais de 49 linhas'
    );
  });

  it('recusa XML com DOCTYPE e não expande entidade desconhecida', () => {
    const header = '<row r="1"><c r="A1" t="inlineStr"><is><t>Nome</t></is></c></row>';
    const evil = sheet(header);
    const doctype = {
      ...evil,
      content: `<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>${evil.content}`,
    };
    expect(() => readXlsxTable(zip([doctype]), isHeader)).toThrow('DOCTYPE');
    const entity = sheet(
      `${header}<row r="2"><c r="A2" t="inlineStr"><is><t>&a;</t></is></c></row>`
    );
    expect(readXlsxTable(zip([entity]), isHeader)?.[1]).toEqual(['&a;']);
  });

  it('recusa um arquivo corrompido', () => {
    const [data, strings] = sheetFiles([['Nome']]);
    expect(() => readXlsxTable(zip([{ ...data!, crc: 1 }, strings!]), isHeader)).toThrow(
      'corrompido'
    );
  });
});
