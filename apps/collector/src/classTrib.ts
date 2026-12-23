import { writeFileSync } from 'node:fs';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  CLASS_TRIB_NEWS_PREFIX,
  CLASS_TRIB_PAGE_URL,
  classTribChangeSchema,
  classTribFileSchema,
  type ClassTribChangeDTO,
  type ClassTribFileDTO,
} from '@monitor-sefaz/contracts';
import { createHttpPageFetcher, PROJECT_USER_AGENT, type PageFetcher } from '@monitor-sefaz/core';
import { diffClassTrib } from './classTribDiff.js';
import { readClassTribTable, type ClassTribTable } from './classTribTable.js';
import type { NewsCandidate } from './news.js';
import { MAX_NEWS_RETRIES } from './newsRetry.js';
import { keepValid, loadStateFile, type Warn } from './stateFile.js';

/**
 * A leitura diária da tabela de cClassTrib (issue #368): quando ler, o que guardar e o que
 * vira publicação do feed. O estado fica em `cclasstrib.json`, junto dos outros dados.
 */
export const CLASS_TRIB_FILE = 'cclasstrib.json';

const HOUR_MS = 60 * 60_000;
export const CLASS_TRIB_REFRESH_MS = 24 * HOUR_MS;

/**
 * Depois das tentativas em rodadas seguidas (a falha costuma ser da máquina do Actions, e
 * a rodada seguinte roda em outra), a página está mesmo fora ou mudou de formato: espera
 * isto entre uma tentativa e outra, para não baixar 4 MB a cada 5 minutos.
 */
export const CLASS_TRIB_BACKOFF_MS = 6 * HOUR_MS;

/** Menos códigos que esta fração da leitura anterior é página pela metade, não mudança. */
const MIN_ROWS_KEPT = 0.8;

/** Teto do histórico: as leituras mais antigas saem primeiro, e a mais nova sempre fica. */
export const MAX_CHANGES = 60;
export const MAX_CHANGES_BYTES = 200_000;

/** Por quantos dias uma mudança é oferecida ao feed, para uma rodada perdida não a perder. */
const NEWS_WINDOW_MS = 7 * 24 * HOUR_MS;

const EMPTY: ClassTribFileDTO = {
  v: 1,
  since: null,
  readAt: null,
  attemptedAt: null,
  failures: 0,
  columns: { cst: [], classTrib: [] },
  rows: [],
  changes: [],
};

/**
 * O estado gravado. Com a tabela fora do formato, a próxima leitura volta a ser ponto de
 * partida (aproveitar só as linhas boas faria as outras parecerem códigos novos), mas o
 * histórico é mantido.
 */
export function loadClassTrib(path: string, warn?: Warn): ClassTribFileDTO {
  return loadStateFile(
    path,
    () => EMPTY,
    (raw, dropped) => {
      const { valid, dropped: invalid } = keepValid(
        classTribChangeSchema,
        Array.isArray(raw.changes) ? raw.changes : []
      );
      dropped('mudança(s) da tabela', invalid);
      const parsed = classTribFileSchema.safeParse({ ...raw, changes: valid });
      if (parsed.success) return parsed.data;
      if (valid.length === 0) return null;
      dropped('leitura(s) da tabela', 1);
      return { ...EMPTY, changes: valid };
    },
    warn
  );
}

/** Se esta rodada deve ler a página. Uma data ilegível ou no futuro conta como velha. */
export function isClassTribDue(state: ClassTribFileDTO, now: number): boolean {
  if (state.failures > 0 && state.failures <= MAX_NEWS_RETRIES) return true;
  const [last, wait] =
    state.failures > 0
      ? [state.attemptedAt, CLASS_TRIB_BACKOFF_MS]
      : [state.readAt, CLASS_TRIB_REFRESH_MS];
  const age = now - Date.parse(last ?? '');
  return !(age >= 0 && age < wait);
}

function capChanges(changes: readonly ClassTribChangeDTO[]): ClassTribChangeDTO[] {
  const kept: ClassTribChangeDTO[] = [];
  let bytes = 0;
  for (const change of changes.slice(0, MAX_CHANGES)) {
    bytes += Buffer.byteLength(JSON.stringify(change));
    if (kept.length > 0 && bytes > MAX_CHANGES_BYTES) break;
    kept.push(change);
  }
  return kept;
}

/** O estado depois de uma leitura boa. Lança se ela trouxe códigos de menos. Função pura. */
export function applyReading(
  state: ClassTribFileDTO,
  table: ClassTribTable,
  now: string
): { state: ClassTribFileDTO; change: ClassTribChangeDTO | null } {
  if (table.rows.length < state.rows.length * MIN_ROWS_KEPT) {
    throw new Error(
      `só ${table.rows.length} linhas, e a leitura anterior tinha ${state.rows.length}`
    );
  }
  const first = state.rows.length === 0;
  const change = first ? null : diffClassTrib(state, table, now);
  return {
    change,
    state: {
      v: 1,
      since: first || !state.since ? now : state.since,
      readAt: now,
      attemptedAt: now,
      failures: 0,
      ...table,
      changes: capChanges(change ? [change, ...state.changes] : state.changes),
    },
  };
}

/** As colunas que apareceram ou sumiram: não viram aviso, mas quem mantém precisa saber. */
function columnNews(before: ClassTribTable, after: ClassTribTable): string[] {
  return (['cst', 'classTrib'] as const).flatMap((kind) => {
    const [was, is] = [before.columns[kind], after.columns[kind]];
    return [
      ...is.filter((column) => !was.includes(column)).map((column) => `+${column}`),
      ...was.filter((column) => !is.includes(column)).map((column) => `-${column}`),
    ];
  });
}

export interface ClassTribLog {
  readonly info: (message: string) => void;
  readonly warn: Warn;
}

const CONSOLE: ClassTribLog = {
  info: (message) => console.log(message),
  warn: (message) => console.warn(message),
};

/** O prazo e o teto da página, que tem 4,2 MB e leva uns 3 s. */
const fetchTablePage: PageFetcher = createHttpPageFetcher({
  deadlineMs: 30_000,
  maxBytes: 16_000_000,
  userAgent: PROJECT_USER_AGENT,
});

/**
 * Lê a tabela, se for a hora, e grava o estado em `path`. Nunca lança: com a página fora
 * do ar, fora do formato ou pela metade, a última leitura e o histórico ficam como estavam,
 * o motivo vai para o log e uma rodada seguinte tenta de novo.
 */
export async function refreshClassTrib(
  path: string,
  now: Date,
  fetchPage: PageFetcher = fetchTablePage,
  log: ClassTribLog = CONSOLE
): Promise<ClassTribFileDTO> {
  let state = loadClassTrib(path, log.warn);
  if (!isClassTribDue(state, now.getTime())) return state;
  const at = now.toISOString();
  try {
    const table = readClassTribTable(await fetchPage(CLASS_TRIB_PAGE_URL));
    const next = applyReading(state, table, at);
    const { change } = next;
    if (state.rows.length === 0) {
      log.info(`cClassTrib: primeira leitura, ${table.rows.length} linhas; só guarda.`);
    } else {
      const columns = columnNews(state, table);
      if (columns.length) log.warn(`cClassTrib: colunas mudaram (${columns.join(', ')}).`);
      log.info(
        `cClassTrib: ${table.rows.length} linhas; ${change ? classTribTitle(change) : 'nada mudou'}.`
      );
    }
    state = next.state;
  } catch (err) {
    log.warn(`cClassTrib: leitura recusada (${err instanceof Error ? err.message : String(err)})`);
    state = { ...state, attemptedAt: at, failures: state.failures + 1 };
  }
  try {
    writeFileSync(path, JSON.stringify(state));
  } catch (err) {
    log.warn(`cClassTrib: não gravou (${err instanceof Error ? err.message : String(err)})`);
  }
  return state;
}

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});
const list = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

/** Até quantos códigos o título cita; acima disso, só conta. */
const CODES_IN_TITLE = 3;

const label = ({ code }: { readonly code: string }) => (code.length === 3 ? `CST ${code}` : code);

/** "entrou 200053; mudaram 12 códigos". */
function changeCounts({ added, removed, changed }: ClassTribChangeDTO): string {
  const group = (codes: readonly { code: string }[], one: string, many: string): string[] => {
    if (codes.length === 0) return [];
    const cited =
      codes.length > CODES_IN_TITLE ? `${codes.length} códigos` : list.format(codes.map(label));
    return [`${codes.length === 1 ? one : many} ${cited}`];
  };
  return [
    ...group(added, 'entrou', 'entraram'),
    ...group(removed, 'saiu', 'saíram'),
    ...group(changed, 'mudou', 'mudaram'),
  ].join('; ');
}

/** O título leva o dia: dois iguais em dias diferentes seriam a mesma publicação no feed. */
export function classTribTitle(change: ClassTribChangeDTO): string {
  const date = dateFmt.format(Date.parse(change.readAt));
  return `Tabela cClassTrib do IBS/CBS em ${date}: ${changeCounts(change)}`;
}

/** Cabe no resumo do feed, que é cortado em 400 caracteres. */
const SUMMARY_BUDGET = 300;

function classTribSummary({ added, removed, changed }: ClassTribChangeDTO): string {
  const lines = [
    ...added.map((row) => `Entrou ${label(row)}: ${row.name}`),
    ...removed.map((row) => `Saiu ${label(row)}: ${row.name}`),
    ...changed.map((row) => `Mudou ${label(row)}: ${row.what.join('; ')}`),
  ].map((line) => (line.length > 200 ? `${line.slice(0, 199).trimEnd()}…` : line));
  const shown: string[] = [];
  let length = 0;
  for (const line of lines) {
    length += line.length + 2;
    if (shown.length > 0 && length > SUMMARY_BUDGET) break;
    shown.push(line);
  }
  const rest = lines.length - shown.length;
  const text = shown.map((line) => (/[.…]$/.test(line) ? line : `${line}.`)).join(' ');
  return `${text}${rest ? ` E mais ${rest}.` : ''} Leitura automática: vale a tabela oficial.`;
}

/**
 * As mudanças recentes como publicações do feed, uma por leitura. São oferecidas a cada
 * atualização, como as Notas Técnicas: a que já entrou é reconhecida pelo `id`. Ele é
 * próprio porque o link é o mesmo em todas.
 *
 * A categoria é a dos Informes Técnicos, que é por onde a tabela é publicada: uma nova
 * derrubaria a aba inteira de quem valida o `news.json` com a lista antiga.
 */
export function classTribNews(state: ClassTribFileDTO, now: number): NewsCandidate[] {
  const monitored: readonly string[] = Object.values(DocumentType);
  return state.changes
    .filter((change) => now - Date.parse(change.readAt) <= NEWS_WINDOW_MS)
    .map((change) => ({
      id: `${CLASS_TRIB_NEWS_PREFIX}${change.readAt}`,
      title: classTribTitle(change),
      link: CLASS_TRIB_PAGE_URL,
      source: 'Portal DF-e do SVRS',
      category: 'technical-report' as const,
      // A página não diz quando a mudança saiu; o feed mostra o dia em que foi vista.
      publishedAt: null,
      documents: change.documents.filter((d): d is DocumentType => monitored.includes(d)),
      summary: classTribSummary(change),
    }));
}
