import { crc32, deflateRawSync } from 'node:zlib';

interface ZipFile {
  readonly name: string;
  readonly content: string;
  /** Mente o tamanho descomprimido no índice do ZIP. */
  readonly declaredSize?: number;
  readonly crc?: number;
}

/** Monta um ZIP de verdade na memória. */
export function zip(files: readonly ZipFile[]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const data = Buffer.from(file.content);
    const packed = deflateRawSync(data);
    const name = Buffer.from(file.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(file.crc ?? crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(file.declaredSize ?? data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, name, packed);
    index.push(entry, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** As partes de uma planilha com uma aba, com os textos em `sharedStrings`, como o Excel grava. */
export function sheetFiles(rows: readonly (readonly string[])[], sheet = 'sheet1'): ZipFile[] {
  const strings: string[] = [];
  const at = new Map<string, number>();
  const id = (text: string): number => {
    if (!at.has(text)) at.set(text, strings.push(text) - 1);
    return at.get(text)!;
  };
  const xml = rows
    .map((cells, r) => {
      const body = cells
        .map((text, c) => {
          const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
          return text
            ? `<c r="${ref}" s="4" t="s"><v>${id(text)}</v></c>`
            : `<c r="${ref}" s="4"/>`;
        })
        .join('');
      return `<row r="${r + 1}" spans="1:16">${body}</row>`;
    })
    .join('');
  return [
    {
      name: `xl/worksheets/${sheet}.xml`,
      content: `<?xml version="1.0"?><worksheet><cols><col min="1"/></cols><sheetData>${xml}</sheetData></worksheet>`,
    },
    {
      name: 'xl/sharedStrings.xml',
      content: `<sst>${strings.map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join('')}</sst>`,
    },
  ];
}

export const xlsx = (rows: readonly (readonly string[])[]): Buffer => zip(sheetFiles(rows));
