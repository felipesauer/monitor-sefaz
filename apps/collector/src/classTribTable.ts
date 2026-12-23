import { createHash } from 'node:crypto';
import type { ClassTribFileDTO, ClassTribRowDTO } from '@monitor-sefaz/contracts';
import { isRecord } from './stateFile.js';

/** O que uma leitura da página traz: as linhas comparadas e as colunas `Ind*` que havia. */
export type ClassTribTable = Pick<ClassTribFileDTO, 'rows' | 'columns'>;

/** Muito acima dos 191 de hoje (18 CSTs e 173 cClassTrib): só barra uma página absurda. */
const MAX_ROWS = 2_000;
const MAX_TEXT = 2_000;

/**
 * O JSON que a página guarda em `var dadosOriginais = [...]`, para montar a tabela no
 * navegador. O fim é achado contando colchetes e chaves fora das strings, e o trecho vai
 * para o `JSON.parse`: o script da página nunca é executado.
 */
export function extractTableJson(html: string): unknown {
  const start = /\bdadosOriginais\s*=\s*(?=\[)/.exec(html);
  if (!start) throw new Error('a página não tem "dadosOriginais = ["');
  const from = start.index + start[0].length;
  let depth = 0;
  let inString = false;
  for (let i = from; i < html.length; i += 1) {
    const char = html[i];
    if (inString) {
      if (char === '\\') i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(from, i + 1));
    }
  }
  throw new Error('o JSON da página não termina');
}

/** Lê os campos de um registro da página; o que não for do tipo esperado interrompe a leitura. */
class FieldReader {
  constructor(
    private readonly raw: Record<string, unknown>,
    private readonly where: string
  ) {}

  public text(key: string): string {
    const value = this.textOrNull(key);
    if (!value) this.fail(key);
    return value;
  }

  /** `undefined` quando a coluna não existe na página. */
  public textOrNull(key: string): string | null | undefined {
    const value = this.raw[key];
    if (value === undefined || value === null) return value;
    if (typeof value !== 'string') this.fail(key);
    // Espaço a mais ou quebra de linha no texto não é mudança da tabela.
    return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) || null;
  }

  /** Só o dia: parte das datas da página traz a hora em que a linha foi gravada. */
  public day(key: string): string | null {
    const value = this.raw[key];
    if (value === null) return null;
    const day = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})(?=T|$)/.exec(value)?.[1] : null;
    if (!day || Number.isNaN(Date.parse(day))) this.fail(key);
    return day;
  }

  public percent(key: string): number | null {
    const value = this.raw[key];
    if (value === null) return null;
    if (typeof value !== 'number' || !(value >= 0 && value <= 100)) this.fail(key);
    return value;
  }

  public integer(key: string): number | null | undefined {
    const value = this.raw[key];
    if (value === undefined || value === null) return value;
    if (!Number.isSafeInteger(value)) this.fail(key);
    return value as number;
  }

  public list(key: string): Record<string, unknown>[] | undefined {
    const value = this.raw[key];
    if (value === undefined) return undefined;
    if (value === null) return [];
    if (!Array.isArray(value) || !value.every(isRecord)) this.fail(key);
    return value;
  }

  /** As colunas `Ind*` e quais estão ligadas; vazia (`null`) conta como desligada. */
  public indicators(): { columns: string[]; on: string[] } {
    const columns = Object.keys(this.raw).filter((key) => /^Ind[A-Z]\w{0,40}$/.test(key));
    for (const key of columns) {
      const value = this.raw[key];
      if (value !== null && typeof value !== 'boolean') this.fail(key);
    }
    return { columns, on: columns.filter((key) => this.raw[key] === true).sort() };
  }

  private fail(key: string): never {
    throw new Error(`${this.where}: ${key} fora do formato`);
  }
}

/**
 * A lista de NCM/NBS do anexo resumida em quantidade e hash: ela é quase toda a página
 * (4 MB), e aqui só interessa saber que mudou.
 */
function annexFields(
  items: Record<string, unknown>[] | undefined
): Pick<ClassTribRowDTO, 'annexItems' | 'annexHash'> {
  if (items === undefined) return {};
  const lines = items.map((item) =>
    [
      'TipoCodigo',
      'CodNcmNbs',
      'TipoPermissao',
      'DescCondicao',
      'DescExcecao',
      'DthIniVig',
      'DthFimVig',
    ]
      .map((key) =>
        String(item[key] ?? '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .join('|')
  );
  const hash = createHash('sha256').update(lines.sort().join('\n')).digest('hex').slice(0, 16);
  return { annexItems: items.length, annexHash: hash };
}

/** Sem os campos que a página não tinha: ausente quer dizer "não dá para comparar". */
const present = <T extends object>(row: T): T =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined)) as T;

/**
 * As linhas da tabela, validadas campo a campo. Uma linha fora do formato recusa a leitura
 * inteira: descartar só ela faria o código aparecer como retirado da tabela.
 *
 * `DthPublicacao` fica de fora de propósito: o SVRS a troca em bloco quando republica a
 * tabela (134 dos 173 códigos têm a mesma), e sozinha não muda nada para quem emite.
 */
export function readClassTribTable(html: string): ClassTribTable {
  const raw = extractTableJson(html);
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('a tabela veio vazia');
  const rows: ClassTribRowDTO[] = [];
  const codes = new Set<string>();
  const columns = { cst: new Set<string>(), classTrib: new Set<string>() };

  const add = (row: ClassTribRowDTO, kind: keyof typeof columns, found: readonly string[]) => {
    if (codes.has(row.code)) throw new Error(`${row.code}: código repetido`);
    if (rows.length >= MAX_ROWS) throw new Error(`mais de ${MAX_ROWS} linhas`);
    codes.add(row.code);
    for (const column of found) columns[kind].add(column);
    rows.push(present(row));
  };

  for (const cst of raw) {
    if (!isRecord(cst) || typeof cst.Cst !== 'string' || !/^\d{3}$/.test(cst.Cst)) {
      throw new Error('CST sem código de 3 dígitos');
    }
    const parent = new FieldReader(cst, `CST ${cst.Cst}`);
    const parentIndicators = parent.indicators();
    add(
      {
        code: cst.Cst,
        name: parent.text('NomeCst'),
        validFrom: parent.day('DthIniVig'),
        validTo: parent.day('DthFimVig'),
        indicators: parentIndicators.on,
      },
      'cst',
      parentIndicators.columns
    );
    const children = parent.list('ClassificacoesTributarias');
    if (!children) throw new Error(`CST ${cst.Cst}: sem ClassificacoesTributarias`);
    for (const child of children) {
      const code = child.CodClassTrib;
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
        throw new Error(`CST ${cst.Cst}: cClassTrib sem código de 6 dígitos`);
      }
      const field = new FieldReader(child, code);
      const indicators = field.indicators();
      // Uma coluna de que tudo depende: sem ela, "deixou de valer para a NF-e" seria falso.
      if (!indicators.columns.includes('IndNfe')) throw new Error(`${code}: sem IndNfe`);
      add(
        {
          code,
          name: field.text('NomeClassTrib'),
          shortName: field.textOrNull('NomeReduzido'),
          validFrom: field.day('DthIniVig'),
          validTo: field.day('DthFimVig'),
          ibsReduction: field.percent('PercRedIbs'),
          cbsReduction: field.percent('PercRedCbs'),
          rateType: field.integer('TipoAliq'),
          simplesRevenueType: field.integer('TipoRbSn'),
          donationType: field.integer('TipoDoacao'),
          annex: field.integer('NroAnexo'),
          ...annexFields(field.list('Anexos')),
          indicators: indicators.on,
        },
        'classTrib',
        indicators.columns
      );
    }
  }
  if (columns.classTrib.size === 0) throw new Error('nenhum cClassTrib na tabela');
  return {
    rows: rows.sort((a, b) => a.code.localeCompare(b.code)),
    columns: { cst: [...columns.cst].sort(), classTrib: [...columns.classTrib].sort() },
  };
}
