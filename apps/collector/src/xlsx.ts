import { crc32, inflateRawSync } from 'node:zlib';
import { decodeEntities } from './newsFeed.js';

/**
 * Leitor mínimo de planilha `.xlsx`, só com o zlib do Node: abre o ZIP, acha a tabela
 * pedida e devolve os textos das células. Não calcula fórmula nem lê estilo, então uma
 * célula de data do Excel vem como o número dela.
 *
 * O arquivo vem de fora e é tratado como não confiável: há teto de bytes descomprimidos
 * (somando as partes lidas) e de linhas, só se abre o que é preciso, e um XML com
 * DOCTYPE é recusado, então não há entidade a expandir. A leitura é por `indexOf`, que
 * só anda para a frente.
 */
export interface XlsxLimits {
  /** Bytes descomprimidos, somando todas as partes abertas. */
  readonly maxInflatedBytes: number;
  readonly maxRows: number;
}

/** A planilha da NFS-e tem 4 MB descomprimidos e 5.572 linhas. */
export const DEFAULT_XLSX_LIMITS: XlsxLimits = { maxInflatedBytes: 40_000_000, maxRows: 20_000 };

const MAX_ENTRIES = 500;
const MAX_COLUMNS = 200;

interface ZipEntry {
  readonly method: number;
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
  readonly offset: number;
}

/** O índice do ZIP (o diretório central, no fim do arquivo): nome → onde está. */
function zipEntries(zip: Buffer): Map<string, ZipEntry> {
  // O registro final tem 22 bytes e pode trazer um comentário de até 65.535.
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0 || end + 22 > zip.length || zip.length - end > 22 + 0xffff) {
    throw new Error('o arquivo não é um ZIP');
  }
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count > MAX_ENTRIES) throw new Error(`ZIP com ${count} arquivos`);
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) {
      throw new Error('índice do ZIP inválido');
    }
    const nameLength = zip.readUInt16LE(at + 28);
    entries.set(zip.toString('utf8', at + 46, at + 46 + nameLength), {
      method: zip.readUInt16LE(at + 10),
      crc: zip.readUInt32LE(at + 16),
      compressedSize: zip.readUInt32LE(at + 20),
      size: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** O texto de um arquivo do ZIP, sem passar de `maxBytes` descomprimidos. */
function readEntry(zip: Buffer, name: string, entry: ZipEntry, maxBytes: number): string {
  if (entry.size > maxBytes) throw new Error(`${name} passa do teto de tamanho`);
  const { offset } = entry;
  if (offset + 30 > zip.length || zip.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error(`${name} não está onde o ZIP diz`);
  }
  const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
  const raw = zip.subarray(start, start + entry.compressedSize);
  let data: Buffer;
  if (entry.method === 0) data = raw;
  else if (entry.method === 8) {
    // O tamanho declarado pode mentir: quem segura é o teto do próprio inflate.
    data = inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.size) });
  } else throw new Error(`${name} usa uma compressão desconhecida (${entry.method})`);
  if (data.length !== entry.size || crc32(data) !== entry.crc) {
    throw new Error(`${name} está corrompido`);
  }
  const xml = data.toString('utf8');
  if (/<!DOCTYPE/i.test(xml)) throw new Error(`${name} traz um DOCTYPE`);
  return xml;
}

/** Os elementos `<tag>` de `xml`, na ordem: atributos e conteúdo. */
function* elements(xml: string, tag: string): Generator<{ attrs: string; body: string }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let at = xml.indexOf(open);
  while (at >= 0) {
    const from = at + open.length;
    const next = xml[from];
    let resume = from;
    // `<c` também é o começo de `<cols>`: só vale quando o nome acaba ali.
    if (next === '>' || next === '/' || next === ' ' || next === '\n' || next === '\r') {
      const gt = xml.indexOf('>', from);
      if (gt < 0) throw new Error('XML cortado no meio');
      if (xml[gt - 1] === '/') {
        yield { attrs: xml.slice(from, gt - 1), body: '' };
        resume = gt + 1;
      } else {
        const end = xml.indexOf(close, gt);
        if (end < 0) throw new Error('XML cortado no meio');
        yield { attrs: xml.slice(from, gt), body: xml.slice(gt + 1, end) };
        resume = end + close.length;
      }
    }
    at = xml.indexOf(open, resume);
  }
}

function textOf(xml: string, tag: string): string {
  let text = '';
  for (const { body } of elements(xml, tag)) text += body;
  return decodeEntities(text);
}

/** "C12" → 2. Sem a referência, `fallback` (a coluna seguinte à anterior). */
function columnIndex(attrs: string, fallback: number): number {
  const letters = /(?:^|\s)r="([A-Z]{1,3})\d+"/.exec(attrs)?.[1];
  if (!letters) return fallback;
  return [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}

function* sheetRows(xml: string, shared: readonly string[]): Generator<string[]> {
  for (const row of elements(xml, 'row')) {
    const cells: string[] = [];
    for (const { attrs, body } of elements(row.body, 'c')) {
      const column = columnIndex(attrs, cells.length);
      if (column >= MAX_COLUMNS) continue;
      const type = /(?:^|\s)t="(\w+)"/.exec(attrs)?.[1];
      while (cells.length < column) cells.push('');
      cells[column] =
        type === 's'
          ? (shared[Number(textOf(body, 'v'))] ?? '')
          : textOf(body, type === 'inlineStr' ? 't' : 'v');
    }
    yield cells;
  }
}

/**
 * As linhas da primeira aba cuja linha inicial `isHeader` reconhece, com ela na frente;
 * `null` se nenhuma servir.
 */
export function readXlsxTable(
  bytes: Uint8Array,
  isHeader: (cells: readonly string[]) => boolean,
  limits: XlsxLimits = DEFAULT_XLSX_LIMITS
): string[][] | null {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = zipEntries(zip);
  let budget = limits.maxInflatedBytes;
  const open = (name: string, entry: ZipEntry): string => {
    const xml = readEntry(zip, name, entry, budget);
    budget -= entry.size;
    return xml;
  };

  const shared: string[] = [];
  const strings = entries.get('xl/sharedStrings.xml');
  if (strings) {
    for (const { body } of elements(open('xl/sharedStrings.xml', strings), 'si')) {
      shared.push(textOf(body, 't'));
    }
  }

  for (const [name, entry] of entries) {
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(name)) continue;
    const table: string[][] = [];
    for (const cells of sheetRows(open(name, entry), shared)) {
      if (table.length === 0 && !isHeader(cells)) break;
      if (table.length > limits.maxRows) {
        throw new Error(`planilha com mais de ${limits.maxRows} linhas`);
      }
      table.push(cells);
    }
    if (table.length > 0) return table;
  }
  return null;
}
