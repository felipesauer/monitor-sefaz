import { DocumentType } from '@monitor-sefaz/catalog';
import type { ClassTribChangeDTO, ClassTribRowDTO } from '@monitor-sefaz/contracts';
import type { ClassTribTable } from './classTribTable.js';

/** As colunas de documento, com o nome que o site usa ou o da própria tabela. */
const DOCUMENTS: Readonly<Record<string, string>> = {
  IndNfe: 'NF-e',
  IndNfce: 'NFC-e',
  IndCte: 'CT-e',
  IndCteos: 'CT-e OS',
  IndBpe: 'BP-e',
  IndBpeta: 'BP-e TA',
  IndBpetm: 'BP-e TM',
  IndNf3e: 'NF3e',
  IndNfcom: 'NFCom',
  IndNfse: 'NFS-e',
  IndNfag: 'NFAg',
  IndNfsvia: 'NFSVia',
  IndNfabi: 'NFABI',
  IndNfgas: 'NFGas',
  IndDere: 'DeRE',
  IndDir: 'DIR',
  IndDuimp: 'Duimp',
};

/** Os documentos que o monitor acompanha, para o filtro do feed. */
const MONITORED: readonly [string, DocumentType][] = [
  ['IndNfe', DocumentType.NFe],
  ['IndNfce', DocumentType.NFCe],
  ['IndCte', DocumentType.CTe],
  ['IndCteos', DocumentType.CTe],
  ['IndBpe', DocumentType.BPe],
  ['IndBpeta', DocumentType.BPe],
  ['IndBpetm', DocumentType.BPe],
  ['IndNfcom', DocumentType.NFCom],
  ['IndNf3e', DocumentType.NF3e],
];

/** As outras colunas `Ind*`. Uma que não está aqui aparece com o nome da coluna. */
const INDICATORS: Readonly<Record<string, string>> = {
  IndExigeTrib: 'exige tributação',
  IndReducaoBc: 'redução da base de cálculo',
  IndReducaoAliq: 'redução de alíquota',
  IndTransferenciaCred: 'transferência de crédito',
  IndDiferimento: 'diferimento',
  IndMonofasica: 'monofásica',
  IndCredPresIbsZfm: 'crédito presumido de IBS na ZFM',
  IndAjusteCompet: 'ajuste de competência',
  IndTribRegular: 'tributação regular',
  IndPermiteCredPres: 'crédito presumido',
  IndEstornoCred: 'estorno de crédito',
  IndPbioDiferenca: 'percentual de biocombustível',
  IndMonoVal: 'monofásica normal',
  IndMonoRetem: 'monofásica sujeita a retenção',
  IndMonoRet: 'monofásica retida anteriormente',
  IndMonoDif: 'monofásica de combustível com diferimento',
};

/** Os textos da própria página para os campos numerados. */
const RATE_TYPES = ['', 'fixa', 'padrão', 'sem alíquota', 'uniforme nacional', 'uniforme setorial'];
const DONATION_TYPES = [
  'não permite indicador de doação',
  'exige indicador de doação',
  'exige indicador de doação, quando tributado',
];
const SIMPLES_TYPES: Readonly<Record<number, string>> = {
  0: 'não é receita bruta',
  1: 'receita bruta interna',
  2: 'receita bruta interna sem cálculo de IBS/CBS',
  3: 'receita bruta de exportação direta',
  4: 'receita bruta de exportação indireta',
  5: 'receita bruta no mercado interno ou na exportação',
  9: 'fornecimento incompatível com o Simples',
};

const day = (value: string): string => value.split('-').reverse().join('/');
const percent = (value: number): string => `${String(value).replace('.', ',')}%`;
const type =
  (names: Readonly<Record<number, string>>) =>
  (value: number): string =>
    names[value] ? `${value}, ${names[value]}` : String(value);

type Field = keyof Omit<ClassTribRowDTO, 'code' | 'indicators'>;

/** Os campos de um valor só, na ordem em que a mudança é contada. */
const FIELDS: readonly [Field, string, (value: never) => string, empty: string][] = [
  ['validFrom', 'início da vigência', day, 'sem data'],
  ['validTo', 'fim da vigência', day, 'sem data'],
  ['ibsReduction', 'redução do IBS', percent, 'nenhuma'],
  ['cbsReduction', 'redução da CBS', percent, 'nenhuma'],
  ['rateType', 'tipo de alíquota', type(RATE_TYPES), 'nenhum'],
  ['annex', 'anexo', String, 'nenhum'],
  ['simplesRevenueType', 'receita bruta do Simples', type(SIMPLES_TYPES), 'nenhuma'],
  ['donationType', 'doação', type(DONATION_TYPES), 'nenhuma'],
];

const EXCERPT = 140;
const BEFORE_CHANGE = 40;

/**
 * O trecho de cada texto em volta do ponto em que eles passam a ser diferentes: há
 * descrições de quase mil caracteres em que muda só o número de um artigo.
 */
function excerpts(before: string, after: string): [string, string] {
  let same = 0;
  while (same < before.length && before[same] === after[same]) same += 1;
  let from = Math.max(0, same - BEFORE_CHANGE);
  // Não começa no meio de uma palavra.
  if (from > 0) from = before.indexOf(' ', from) + 1 || from;
  if (from > same) from = same;
  const cut = (text: string) =>
    `${from > 0 ? '…' : ''}${text.slice(from, from + EXCERPT).trim()}${text.length > from + EXCERPT ? '…' : ''}`;
  return [cut(before), cut(after)];
}

function textChange(
  label: string,
  before: string | null | undefined,
  after: string | null | undefined
): string[] {
  if (before === undefined || after === undefined || before === after) return [];
  const [was, is] = excerpts(before ?? '', after ?? '');
  return [`${label}: ${is ? `“${is}”` : 'vazia'} (antes, ${was ? `“${was}”` : 'vazia'})`];
}

const list = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

/** O que mudou nas colunas `Ind*`, só nas que as duas leituras tinham. */
function indicatorChanges(
  before: ClassTribRowDTO,
  after: ClassTribRowDTO,
  common: ReadonlySet<string>
): string[] {
  const only = (a: ClassTribRowDTO, b: ClassTribRowDTO) =>
    a.indicators.filter((key) => common.has(key) && !b.indicators.includes(key));
  const say = (keys: readonly string[], docs: string, others: string): string[] => {
    const documents = Object.keys(DOCUMENTS).filter((key) => keys.includes(key));
    const rest = keys.filter((key) => !(key in DOCUMENTS)).map((key) => INDICATORS[key] ?? key);
    return [
      ...(documents.length
        ? [`${docs} ${list.format(documents.map((key) => DOCUMENTS[key]!))}`]
        : []),
      ...(rest.length ? [`${others}: ${list.format(rest)}`] : []),
    ];
  };
  return [
    ...say(only(after, before), 'passou a valer para', 'indicador ligado'),
    ...say(only(before, after), 'deixou de valer para', 'indicador desligado'),
  ];
}

/** O que mudou numa linha, em frases curtas; vazio quando nada mudou. */
function rowChanges(
  before: ClassTribRowDTO,
  after: ClassTribRowDTO,
  common: ReadonlySet<string>
): string[] {
  const what: string[] = [];
  for (const [field, label, show, empty] of FIELDS) {
    const [was, is] = [before[field], after[field]];
    // Coluna que uma das leituras não tinha: não dá para dizer que o valor mudou.
    if (was === undefined || is === undefined || was === is) continue;
    const text = (value: unknown) => (value === null ? empty : show(value as never));
    what.push(`${label}: ${text(is)} (antes, ${text(was)})`);
  }
  what.push(...indicatorChanges(before, after, common));
  if (before.annexHash && after.annexHash && before.annexHash !== after.annexHash) {
    what.push(
      before.annexItems === after.annexItems
        ? 'itens da lista do anexo mudaram'
        : `lista do anexo: ${after.annexItems} itens (antes, ${before.annexItems})`
    );
  }
  what.push(...textChange('descrição', before.name, after.name));
  what.push(...textChange('descrição reduzida', before.shortName, after.shortName));
  return what;
}

const nameOf = ({ code, name, shortName }: ClassTribRowDTO) => ({
  code,
  name: (shortName ?? name).slice(0, 200),
});

/** O que entrou, saiu e mudou entre duas leituras; `null` quando nada mudou. Função pura. */
export function diffClassTrib(
  before: ClassTribTable,
  after: ClassTribTable,
  readAt: string
): ClassTribChangeDTO | null {
  const old = new Map(before.rows.map((row) => [row.code, row]));
  const current = new Map(after.rows.map((row) => [row.code, row]));
  const inBoth = (a: readonly string[], b: readonly string[]) =>
    new Set(a.filter((column) => b.includes(column)));
  const common = {
    cst: inBoth(before.columns.cst, after.columns.cst),
    classTrib: inBoth(before.columns.classTrib, after.columns.classTrib),
  };

  const added = after.rows.filter((row) => !old.has(row.code));
  const removed = before.rows.filter((row) => !current.has(row.code));
  const changed = after.rows.flatMap((row) => {
    const previous = old.get(row.code);
    if (!previous) return [];
    const what = rowChanges(previous, row, row.code.length === 3 ? common.cst : common.classTrib);
    return what.length ? [{ row, previous, what }] : [];
  });
  if (added.length + removed.length + changed.length === 0) return null;

  // O documento que o código deixou de aceitar também é afetado: conta o antes e o depois.
  const touched = [...added, ...removed, ...changed.flatMap((c) => [c.row, c.previous])];
  const documents = MONITORED.filter(([column]) =>
    touched.some((row) => row.indicators.includes(column))
  ).map(([, document]) => document);
  return {
    readAt,
    added: added.map(nameOf),
    removed: removed.map(nameOf),
    changed: changed.map(({ row, what }) => ({ ...nameOf(row), what })),
    documents: [...new Set(documents)],
  };
}
