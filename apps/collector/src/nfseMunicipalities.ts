import { ALL_UFS } from '@monitor-sefaz/catalog';
import { PROJECT_USER_AGENT } from '@monitor-sefaz/core';
import {
  nfseMunicipalitiesFileSchema,
  type NfseMunicipalitiesFileDTO,
  type NfseMunicipalityRow,
  type NfseMunicipalityStatus,
} from '@monitor-sefaz/contracts';
import { ADHESION_NAMES, MUNICIPALITY_NAMES } from './municipalityNames.js';
import { isRecord, loadStateFile, stringOr, type Warn } from './stateFile.js';
import { readXlsxTable } from './xlsx.js';

/**
 * A adesão dos municípios à NFS-e Nacional, lida uma vez por semana da planilha que o
 * portal gov.br/nfse publica na página "Monitoramento das Adesões".
 *
 * O que as colunas querem dizer, pelas fontes oficiais (Guia do Painel Administrativo
 * Municipal v1.4, itens 1.1 e 3.3, e Perguntas Frequentes, item 1.2):
 *
 * - `StatusConvenioSEFIN`: o município entra no sistema como não ativo ao assinar o
 *   convênio e só passa a ativo depois de concluir a parametrização, quando chega a data
 *   de início de vigência. "Conveniado Ativo" é o "Ativo na Plataforma" das perguntas
 *   frequentes: já compartilha as notas do sistema próprio ou emite pelo nacional.
 * - `Início de Vigência`: a data dessa ativação; num convênio não ativo, só a prevista
 *   (a lista de 24/11/2026 tem 26 assim, com data já vencida).
 * - `AderenteEmissorNacional`: se o município habilitou os emissores públicos nacionais.
 *
 * `AtivoNaBase`, `AtivoUltimoPeriodo` e `Situação` não têm definição publicada, e o
 * módulo de `AderenteMAN` ainda está em teste: nenhuma delas é usada.
 */
const FOLDER = 'municipios/monitoramento-adesoes';
/** A página que a pessoa abre; ela se monta no navegador, por isso a coleta lê o JSON. */
export const ADHESION_PAGE = `https://www.gov.br/nfse/pt-br/${FOLDER}`;
export const ADHESION_API = `https://www.gov.br/nfse/++api++/pt-br/${FOLDER}`;

const DAY_MS = 24 * 60 * 60_000;
export const MUNICIPALITIES_REFRESH_MS = 7 * DAY_MS;
/** Prazo da leitura inteira: a rodada só publica o site depois dela. */
export const MUNICIPALITIES_TIMEOUT_MS = 45_000;
/**
 * Uma falha costuma ser da máquina do Actions, e a rodada seguinte, em outra, lê (ver
 * `newsRetry.ts`). Depois de algumas tentativas seguidas, passa a esperar mais.
 */
export const MAX_QUICK_RETRIES = 3;
export const SLOW_RETRY_MS = 6 * 60 * 60_000;

/** A página em JSON tem 11 KB, e a planilha, 550 KB. */
const MAX_PAGE_BYTES = 2_000_000;
const MAX_SHEET_BYTES = 8_000_000;

/** O Brasil tem 5.571 municípios, e a lista traz todos. */
export const MIN_MUNICIPALITIES = 5_000;
/** Queda, de uma lista para a outra, que é defeito da planilha, e não município saindo. */
const MAX_DROP = 0.05;
/** Linhas ilegíveis toleradas: acima disto, foi a planilha que mudou. */
const MAX_UNREADABLE = 0.01;

/** Muda quando a leitura muda, para a mesma planilha ser lida de novo. */
const READER_VERSION = 2;

/** O que a coleta guarda de uma rodada para a outra (`nfse-municipalities-state.json`). */
export interface MunicipalitiesState {
  readonly reader: number;
  /** A última planilha lida e a etiqueta dela, para não baixar de novo a mesma. */
  readonly url: string;
  readonly etag: string;
  /** Falhas seguidas desde a última leitura que deu certo, e quando foi a última. */
  readonly failures: number;
  readonly failedAt: string;
}

const NO_STATE: MunicipalitiesState = {
  reader: READER_VERSION,
  url: '',
  etag: '',
  failures: 0,
  failedAt: '',
};

export function loadMunicipalitiesState(path: string, warn?: Warn): MunicipalitiesState {
  return loadStateFile<MunicipalitiesState>(
    path,
    () => NO_STATE,
    (raw) => ({
      reader: Number(raw.reader) || 0,
      url: stringOr(raw.url, ''),
      etag: stringOr(raw.etag, ''),
      failures: Number.isInteger(raw.failures) ? Math.max(0, Number(raw.failures)) : 0,
      failedAt: stringOr(raw.failedAt, ''),
    }),
    warn
  );
}

/** A última lista publicada; `null` se ainda não há uma ou se o arquivo não serve. */
export function loadMunicipalities(path: string, warn?: Warn): NfseMunicipalitiesFileDTO | null {
  return loadStateFile<NfseMunicipalitiesFileDTO | null>(
    path,
    () => null,
    (raw) => nfseMunicipalitiesFileSchema.safeParse(raw).data ?? null,
    warn
  );
}

/** Se é a hora de ler: uma vez por semana e, depois de uma falha, nas rodadas seguintes. */
export function shouldReadMunicipalities(
  published: NfseMunicipalitiesFileDTO | null,
  state: MunicipalitiesState,
  now: number
): boolean {
  if (state.failures > 0) {
    const waited = now - Date.parse(state.failedAt);
    return state.failures <= MAX_QUICK_RETRIES || !(waited < SLOW_RETRY_MS);
  }
  if (!published || state.reader !== READER_VERSION) return true;
  return !(now - Date.parse(published.checkedAt) < MUNICIPALITIES_REFRESH_MS);
}

/** `AAAA-MM-DD` de um dia que existe; `null` se não existe. */
function isoDay(year: string, month: string, day: string): string | null {
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const time = Date.parse(`${iso}T00:00:00Z`);
  // `2026-02-31` vira 3 de março no Date: só vale o dia que volta igual.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) ? iso : null;
}

export interface AdhesionSheet {
  readonly url: string;
  readonly listDate: string;
}

/**
 * A planilha mais nova da pasta, no JSON da página. O nome muda a cada lista e traz a
 * data ("municipios-aderentes-20261124.xlsx"); sem data no nome, vale a de publicação.
 * Só serve um endereço dentro da própria pasta, no www.gov.br.
 */
export function findAdhesionSheet(page: unknown, now: Date): AdhesionSheet | null {
  const items = isRecord(page) && Array.isArray(page.items) ? page.items : [];
  const latest = new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10);
  const sheets: (AdhesionSheet & { published: string })[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const url = stringOr(item['@id'], '');
    const name = url.startsWith(`${ADHESION_PAGE}/`) ? url.slice(ADHESION_PAGE.length + 1) : '';
    if (!/^[a-z0-9][a-z0-9._-]{0,150}\.xlsx$/i.test(name)) continue;
    const published = stringOr(item.effective, '');
    const inName = /(?<!\d)(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?!\d)/.exec(name);
    const fromName = inName ? isoDay(inName[1]!, inName[2]!, inName[3]!) : null;
    const [year = '', month = '', day = ''] = published.slice(0, 10).split('-');
    const listDate = fromName && fromName <= latest ? fromName : isoDay(year, month, day);
    if (listDate) sheets.push({ url, listDate, published });
  }
  const adhesion = sheets.filter((s) => s.url.includes('/municipios-aderentes'));
  const newest = (adhesion.length ? adhesion : sheets).sort(
    (a, b) => b.listDate.localeCompare(a.listDate) || b.published.localeCompare(a.published)
  )[0];
  return newest ? { url: newest.url, listDate: newest.listDate } : null;
}

/** Sem acento, sem maiúscula e sem pontuação: para comparar rótulos e nomes. */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const COLUMNS = {
  uf: 'uf',
  name: 'nomemunicipio',
  agreement: 'statusconveniosefin',
  issuer: 'aderenteemissornacional',
  since: 'iniciodevigencia',
} as const;

const AGREEMENT: Readonly<Record<string, boolean>> = {
  conveniadoativo: true,
  conveniadonaoativo: false,
};
const YES_NO: Readonly<Record<string, boolean>> = { sim: true, nao: false };

/**
 * O dia de uma célula: texto `DD/MM/AAAA`, como a lista traz, ou o número de série do
 * Excel, se um dia a coluna virar data de verdade. `undefined` quando não é data.
 */
function cellDay(text: string): string | null | undefined {
  if (!text) return null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (br) return isoDay(br[3]!, br[2]!, br[1]!) ?? undefined;
  if (/^[3-7]\d{4}$/.test(text)) {
    return new Date(Date.UTC(1899, 11, 30) + Number(text) * DAY_MS).toISOString().slice(0, 10);
  }
  return undefined;
}

let officialNames: Map<string, string> | undefined;

/** O nome com acentos, pela tabela oficial; sem ele lá, como veio. */
export function readableName(uf: string, name: string): string {
  officialNames ??= new Map(
    [...Object.entries(ADHESION_NAMES), ...Object.entries(MUNICIPALITY_NAMES)].flatMap(
      ([code, names]) => names.split('|').map((n) => [`${code}:${plain(n)}`, n] as const)
    )
  );
  return officialNames.get(`${uf}:${plain(name)}`) ?? name;
}

export interface ParsedMunicipalities {
  readonly ufs: Record<string, NfseMunicipalityRow[]>;
  readonly total: number;
  /** Linhas com UF, nome, situação ou data que não deu para ler. */
  readonly unreadable: number;
}

/** Lê a planilha. Uma planilha sem as colunas esperadas é erro. */
export function parseMunicipalities(bytes: Uint8Array): ParsedMunicipalities {
  const wanted = Object.values(COLUMNS);
  const table = readXlsxTable(bytes, (cells) => {
    const labels = new Set(cells.map(plain));
    return wanted.every((label) => labels.has(label));
  });
  if (!table) throw new Error('a planilha não tem as colunas esperadas');
  const labels = table[0]!.map(plain);
  const index = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, label]) => [key, labels.indexOf(label)])
  ) as Record<keyof typeof COLUMNS, number>;

  const ufs: Record<string, NfseMunicipalityRow[]> = {};
  const seen = new Set<string>();
  let unreadable = 0;
  for (const cells of table.slice(1)) {
    const cell = (key: keyof typeof COLUMNS): string =>
      (cells[index[key]] ?? '').replace(/\s+/g, ' ').trim();
    if (cells.every((text) => !text.trim())) continue;
    const uf = cell('uf').toUpperCase();
    const name = cell('name');
    const active = AGREEMENT[plain(cell('agreement'))];
    const issuer = YES_NO[plain(cell('issuer'))];
    const since = cellDay(cell('since'));
    const key = `${uf}:${plain(name)}`;
    if (
      !(ALL_UFS as readonly string[]).includes(uf) ||
      !/\p{L}/u.test(name) ||
      name.length > 80 ||
      active === undefined ||
      issuer === undefined ||
      since === undefined ||
      seen.has(key)
    ) {
      unreadable += 1;
      continue;
    }
    seen.add(key);
    const status: NfseMunicipalityStatus = !active ? 'inactive' : issuer ? 'issuer' : 'active';
    (ufs[uf] ??= []).push([readableName(uf, name), status, since]);
  }
  for (const rows of Object.values(ufs)) rows.sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  return {
    ufs: Object.fromEntries(Object.entries(ufs).sort(([a], [b]) => a.localeCompare(b))),
    total: seen.size,
    unreadable,
  };
}

const allRows = (file: Pick<NfseMunicipalitiesFileDTO, 'ufs'>): NfseMunicipalityRow[] =>
  Object.values(file.ufs).flat();
const activeCount = (rows: readonly NfseMunicipalityRow[]): number =>
  rows.filter((row) => row[1] !== 'inactive').length;

/**
 * Por que não publicar o que foi lido, ou `null` se está bom. Uma lista muito menor que a
 * anterior, ou com muita linha ilegível, é a planilha que mudou, e a última fica no ar.
 */
export function rejectMunicipalities(
  next: ParsedMunicipalities,
  previous: NfseMunicipalitiesFileDTO | null,
  minTotal = MIN_MUNICIPALITIES
): string | null {
  if (next.unreadable > (next.total + next.unreadable) * MAX_UNREADABLE) {
    return `${next.unreadable} linhas fora do formato`;
  }
  if (next.total < minTotal) return `só ${next.total} municípios`;
  const rows = allRows(next);
  const active = activeCount(rows);
  const undated = rows.filter((row) => row[1] !== 'inactive' && row[2] === null).length;
  if (undated > active * MAX_DROP) return `${undated} convênios ativos sem data de vigência`;
  if (!previous) return null;
  const before = allRows(previous);
  if (next.total < before.length * (1 - MAX_DROP)) {
    return `de ${before.length} para ${next.total} municípios`;
  }
  if (active < activeCount(before) * (1 - MAX_DROP)) {
    return `de ${activeCount(before)} para ${active} convênios ativos`;
  }
  return null;
}

/** O `fetch` do Node; nos testes, um de mentira. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Um GET com teto de bytes, já descontada a compressão da resposta. Redirecionamento é
 * erro: o endereço conferido é o endereço lido.
 */
async function get(
  fetcher: Fetch,
  url: string,
  maxBytes: number,
  signal: AbortSignal,
  headers: Record<string, string>
): Promise<{ status: number; etag: string; bytes: Buffer }> {
  const res = await fetcher(url, {
    redirect: 'error',
    signal,
    headers: { 'User-Agent': PROJECT_USER_AGENT, ...headers },
  });
  // O gov.br acrescenta à etiqueta um sufixo por visita (":dtagent…"), que ele mesmo não
  // reconhece na volta.
  const etag = (res.headers.get('etag') ?? '').replace(/:dtagent[^"]*(?="$)/, '');
  if (res.status === 304) return { status: 304, etag, bytes: Buffer.alloc(0) };
  if (res.status !== 200) throw new Error(`HTTP ${res.status} em ${url}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw new Error(`mais de ${maxBytes} bytes em ${url}`);
    chunks.push(chunk);
  }
  return { status: 200, etag, bytes: Buffer.concat(chunks) };
}

/** A mensagem de um erro com a causa dele: o `fetch` só diz "fetch failed". */
function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause instanceof Error ? ` (${err.cause.message})` : '';
  return `${err.message}${cause}`.slice(0, 300);
}

export interface MunicipalitiesUpdate {
  /** O que publicar; o de antes quando a leitura falhou. */
  readonly file: NfseMunicipalitiesFileDTO | null;
  readonly state: MunicipalitiesState;
  readonly ok: boolean;
  /** A linha de log da leitura. */
  readonly note: string;
}

/**
 * Lê a lista oficial. Se a planilha é a mesma da última vez (HTTP 304), só anota que foi
 * conferida. Qualquer falha devolve a última lista como estava.
 */
export async function updateMunicipalities(
  published: NfseMunicipalitiesFileDTO | null,
  state: MunicipalitiesState,
  now: Date,
  fetcher: Fetch = fetch,
  options: { minTotal?: number; timeoutMs?: number } = {}
): Promise<MunicipalitiesUpdate> {
  const checkedAt = now.toISOString();
  try {
    const signal = AbortSignal.timeout(options.timeoutMs ?? MUNICIPALITIES_TIMEOUT_MS);
    const page = await get(fetcher, ADHESION_API, MAX_PAGE_BYTES, signal, {
      Accept: 'application/json',
    });
    const sheet = findAdhesionSheet(JSON.parse(page.bytes.toString('utf8')), now);
    if (!sheet) throw new Error('nenhuma planilha na página de adesões');

    const known =
      published?.sourceUrl === sheet.url &&
      state.url === sheet.url &&
      state.reader === READER_VERSION &&
      state.etag !== '';
    // Sem o `/@@download/file`, o gov.br devolve a página do arquivo, e não o arquivo.
    const res = await get(fetcher, `${sheet.url}/@@download/file`, MAX_SHEET_BYTES, signal, {
      Accept: '*/*',
      ...(known ? { 'If-None-Match': state.etag } : {}),
    });
    if (res.status === 304) {
      if (!known) throw new Error('HTTP 304 sem etiqueta enviada');
      return {
        file: { ...published, checkedAt },
        state: { ...state, failures: 0, failedAt: '' },
        ok: true,
        note: `a lista de ${published.listDate} segue a mais nova`,
      };
    }

    const parsed = parseMunicipalities(res.bytes);
    const reason = rejectMunicipalities(parsed, published, options.minTotal);
    if (reason) throw new Error(`lista de ${sheet.listDate} recusada: ${reason}`);
    const file = nfseMunicipalitiesFileSchema.parse({
      v: 1,
      listDate: sheet.listDate,
      checkedAt,
      sourceUrl: sheet.url,
      ufs: parsed.ufs,
    } satisfies NfseMunicipalitiesFileDTO);
    return {
      file,
      state: { ...NO_STATE, url: sheet.url, etag: res.etag },
      ok: true,
      note:
        `lista de ${sheet.listDate} com ${parsed.total} municípios, ` +
        `${activeCount(allRows(file))} com convênio ativo` +
        (parsed.unreadable ? ` (${parsed.unreadable} linhas fora do formato)` : ''),
    };
  } catch (err) {
    const failures = state.failures + 1;
    return {
      file: published,
      state: { ...state, failures, failedAt: checkedAt },
      ok: false,
      note:
        `falhou pela ${failures}ª vez seguida (${describe(err)}); ` +
        (published ? `fica a lista de ${published.listDate}` : 'ainda não há lista'),
    };
  }
}
