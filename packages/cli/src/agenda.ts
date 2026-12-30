import { staleNote, updatedAt } from './format.js';
import { docLabel, fetchSiteText } from './status.js';

/** Até quantos dias adiante o `--days` do agenda olha. Sem ele, tudo o que há marcado. */
export const AGENDA_MAX_DAYS = 365;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Brasília não tem horário de verão desde 2019: UTC-3 fixo. */
const OFFSET_MS = 3 * HOUR_MS;
/** A coleta lê os portais de hora em hora: isto tolera duas leituras perdidas. */
const FRESH_MS = 3 * HOUR_MS;
/** Uma nota sem data lida só é lacuna se for destes últimos anos, como no site. */
const UNREAD_MAX_AGE_DAYS = 2 * 365;
/** Um aviso mais velho que isto, com a data da nota já passada, não é mais novidade. */
const NOTICE_DAYS = 60;

interface Outage {
  title: string;
  link: string | null;
  documents: string[];
  /** O dia da parada em Brasília (`AAAA-MM-DD`). */
  date: string;
  /** ISO 8601; `null` quando o aviso não traz um horário claro. */
  start: string | null;
  end: string | null;
}

interface SundayWindow {
  status: 'clear' | 'notice';
  text: string;
  sunday: string;
  readAt: string;
}

interface MaintenanceFile {
  updatedAt: string;
  window: SundayWindow | null;
  outages: Outage[];
}

interface RolloutRow {
  version: string;
  scope: string | null;
  homologation: string | null;
  production: string | null;
}

interface Publication {
  title: string;
  link: string | null;
  category: string;
  documents: string[];
  publishedAt: string | null;
  firstSeenAt: string;
  /** Ausente enquanto o PDF não foi lido; vazio se ele não tem a tabela de datas. */
  rollout: RolloutRow[] | null;
  deadlines: { what: string; date: string }[];
  /** As notas cujas datas este aviso do portal muda. */
  cites: { document: string; number: string }[];
}

interface NewsFile {
  updatedAt: string;
  items: Publication[];
}

// ---------------------------------------------------------------- leitura

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Texto de portal, sem caractere de controle: ele vai para o terminal de quem chama. */
const clean = (value: unknown): string | null =>
  typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : null;

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isRealDate(value);
const instantOrNull = (value: unknown): string | null =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const records = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRecord) : []);

function invalid(file: string): never {
  throw new Error(`o ${file} veio num formato inesperado`);
}

async function fetchJson(siteUrl: string, file: string, fetchImpl: typeof fetch): Promise<Raw> {
  const text = await fetchSiteText(siteUrl, `data/${file}`, fetchImpl);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return invalid(file);
  }
  return isRecord(body) && typeof body.updatedAt === 'string' ? body : invalid(file);
}

function parseOutage(raw: unknown): Outage {
  const title = isRecord(raw) ? clean(raw.title) : null;
  // Descartar uma parada ilegível e dizer "nada marcado" esconderia justamente ela.
  if (!isRecord(raw) || title === null || !isDay(raw.date)) return invalid('maintenance.json');
  return {
    title,
    link: clean(raw.link),
    documents: strings(raw.documents),
    date: raw.date,
    start: instantOrNull(raw.start),
    end: instantOrNull(raw.end),
  };
}

function parseWindow(raw: unknown): SundayWindow | null {
  if (!isRecord(raw)) return null;
  const { status, sunday } = raw;
  const text = clean(raw.text);
  const readAt = instantOrNull(raw.readAt);
  if ((status !== 'clear' && status !== 'notice') || text === null || !isDay(sunday) || !readAt) {
    return null;
  }
  return { status, text, sunday, readAt };
}

export async function fetchMaintenance(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<MaintenanceFile> {
  const body = await fetchJson(siteUrl, 'maintenance.json', fetchImpl);
  if (!Array.isArray(body.outages)) return invalid('maintenance.json');
  return {
    updatedAt: body.updatedAt as string,
    window: parseWindow(body.window),
    outages: body.outages.map(parseOutage),
  };
}

function parsePublication(raw: unknown): Publication {
  const title = isRecord(raw) ? clean(raw.title) : null;
  if (
    !isRecord(raw) ||
    title === null ||
    typeof raw.category !== 'string' ||
    typeof raw.firstSeenAt !== 'string'
  ) {
    return invalid('news.json');
  }
  return {
    title,
    link: clean(raw.link),
    category: raw.category,
    documents: strings(raw.documents),
    publishedAt: isDay(raw.publishedAt) ? raw.publishedAt : null,
    firstSeenAt: raw.firstSeenAt,
    rollout: Array.isArray(raw.rollout)
      ? records(raw.rollout).map((row) => ({
          version: clean(row.version) ?? '',
          scope: clean(row.scope),
          homologation: clean(row.homologation),
          production: clean(row.production),
        }))
      : null,
    deadlines: records(raw.deadlines).flatMap(({ what, date }) => {
      const text = clean(what);
      return text && isDay(date) ? [{ what: text, date }] : [];
    }),
    cites: records(raw.dateNotice).flatMap(({ document, number }) =>
      typeof document === 'string' && typeof number === 'string' ? [{ document, number }] : []
    ),
  };
}

export async function fetchNews(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<NewsFile> {
  const body = await fetchJson(siteUrl, 'news.json', fetchImpl);
  if (!Array.isArray(body.items)) return invalid('news.json');
  return { updatedAt: body.updatedAt as string, items: body.items.map(parsePublication) };
}

// ---------------------------------------------------------------- datas das notas
//
// As mesmas regras da página Agenda (`apps/web/src/lib/agenda.ts`) e do
// `@monitor-sefaz/contracts` (`note-versions.ts`, `maintenance-window.ts`), copiadas para o
// CLI não ter dependências; um teste compara as duas.

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DATES = /(?:\d{1,2}\/)?\d{1,2}\/\d{4}|\d{1,2} (?:de )?\p{L}{3,} (?:de )?\d{4}/gu;

function isRealDate(date: string): boolean {
  const [y, m, d = 1] = date.split('-').map(Number);
  const real = new Date(Date.UTC(y!, m! - 1, d));
  return real.getUTCMonth() === m! - 1 && real.getUTCDate() === d;
}

/** "14/12/2026", "04 maio 2026" ou "03/2027" em `AAAA-MM-DD`, ou `AAAA-MM` se só há o mês. */
function rolloutDate(text: string): string | null {
  const pad = (value: string) => value.padStart(2, '0');
  const full = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (full) return `${full[3]}-${pad(full[2]!)}-${pad(full[1]!)}`;
  const named = /(\d{1,2}) (?:de )?(\p{L}{3})\p{L}* (?:de )?(\d{4})/u.exec(text);
  const month = named ? MONTHS.indexOf(named[2]!.toLowerCase()) + 1 : 0;
  if (named && month > 0) return `${named[3]}-${pad(String(month))}-${pad(named[1]!)}`;
  const monthOnly = /(?<!\d)(\d{1,2})\/(\d{4})/.exec(text);
  return monthOnly ? `${monthOnly[2]}-${pad(monthOnly[1]!)}` : null;
}

const datesIn = (text: string | null): string[] => [
  ...new Set((text?.match(DATES) ?? []).flatMap((m) => rolloutDate(m) ?? [])),
];

/** A data da célula, só quando há uma e ela existe no calendário. */
function onlyDate(text: string | null): string | null {
  const dates = datesIn(text);
  return dates.length === 1 && isRealDate(dates[0]!) ? dates[0]! : null;
}

/** Se a data ainda não passou; só com o mês, enquanto o mês não acabar. */
const isAhead = (date: string, today: string): boolean => date >= today.slice(0, date.length);

/** A célula parece ter uma data que ainda importa, mas não dá para dizer qual. */
function isUnclear(text: string | null, current: boolean, today: string): boolean {
  if (text === null || onlyDate(text) !== null) return false;
  const dates = datesIn(text);
  return dates.length > 0
    ? dates.some((date) => isAhead(date, today))
    : current && /\d\/\d/.test(text);
}

const noteNumber = (title: string): string | null => {
  const m = /(?<!\d)(20\d{2})[._](\d{3})(?!\d)/.exec(title);
  return m ? `${m[1]}.${m[2]}` : null;
};

const noteVersion = (title: string): string => {
  const m = /v(?:ers[ãa]o)?\.?\s?(\d+)\.(\d{1,2})(?!\d)\s?([a-z]?)(?![\p{L}\d])/iu.exec(title);
  return m ? `${m[1]}.${m[2]!.padEnd(2, '0')}${m[3]}` : '';
};

const noteKey = (item: Publication): string => {
  const name =
    noteNumber(item.title) ??
    item.title
      .toLowerCase()
      .replace(/v(?:ers[ãa]o)?\.?\s?\d+\.\d+.*$/, '')
      .replace(/[^\p{L}\d]+/gu, ' ')
      .trim();
  return `${item.documents[0] ?? ''}|${name}`;
};

/** O dia da publicação; sem ele, o ano do número da nota, ou o dia em que a coleta a viu. */
function sortKey(item: Publication): string {
  if (item.publishedAt) return item.publishedAt;
  const year = /\b((?:19|20)\d{2})\.\d{3}\b/.exec(item.title)?.[1];
  return year ? `${year}-01-01` : item.firstSeenAt.slice(0, 10);
}

function isNewer(a: Publication, b: Publication): boolean {
  const [va, vb] = [noteVersion(a.title), noteVersion(b.title)];
  const order = va && vb ? va.localeCompare(vb, 'en', { numeric: true }) : 0;
  return order === 0 ? sortKey(a) > sortKey(b) : order > 0;
}

/** Só as Notas Técnicas, cada uma na versão mais nova. O pacote de schemas não é a nota. */
export function latestNotes(items: readonly Publication[]): Publication[] {
  const latest = new Map<string, Publication>();
  for (const item of items) {
    if (item.category !== 'technical-note' || /\.(?:zip|rar|7z|xsd)$/i.test(item.link ?? ''))
      continue;
    const known = latest.get(noteKey(item));
    if (!known || isNewer(item, known)) latest.set(noteKey(item), item);
  }
  const kept = new Set(latest.values());
  return items.filter((item) => kept.has(item));
}

/** O aviso mais novo do portal que muda datas da nota e saiu depois dela. */
function laterNotice(item: Publication, items: readonly Publication[]): Publication | null {
  const number = noteNumber(item.title);
  return (
    items
      .filter(
        (n) =>
          sortKey(n) >= sortKey(item) &&
          n.cites.some((c) => c.number === number && item.documents.includes(c.document))
      )
      .sort((a, b) => sortKey(b).localeCompare(sortKey(a)))[0] ?? null
  );
}

// ---------------------------------------------------------------- a agenda

export interface AgendaMaintenance {
  type: 'maintenance';
  date: string;
  start: string | null;
  end: string | null;
  documents: string[];
  title: string;
  link: string | null;
}

export interface AgendaDate {
  /** `obligation`: o dia em que um documento passa a ser obrigatório. */
  type: 'homologation' | 'production' | 'obligation';
  /** `AAAA-MM-DD`, ou `AAAA-MM` quando a nota só diz o mês. */
  date: string;
  /** A tabela diz "até" a data. */
  until: boolean;
  documents: string[];
  /** "2026.006"; `null` quando o título não traz o número. */
  note: string | null;
  version: string | null;
  /** O que entra na data, com as palavras da tabela, quando ela separa. */
  scopes: string[];
  title: string;
  link: string | null;
  /** A data só aparece na linha de uma versão anterior: a atual pode tê-la trocado. */
  older: boolean;
  /** Um aviso posterior do portal que mexe nas datas desta nota: confira nele. */
  notice: AgendaNotice | null;
}

export interface AgendaNotice {
  title: string;
  publishedAt: string | null;
  link: string | null;
}

/** Uma nota que não entra na lista de datas. */
export interface AgendaNote {
  title: string;
  documents: string[];
  link: string | null;
}

export type AgendaEntry = AgendaMaintenance | AgendaDate;

export interface AgendaView {
  /** Quando os avisos do SVRS e as publicações foram lidos (ISO 8601). */
  maintenanceReadAt: string;
  notesReadAt: string;
  /** Alguma das duas leituras tem mais de 3 horas. */
  stale: boolean;
  documents: readonly string[];
  /** O período pedido em `--days`; `null` = tudo o que há marcado. */
  days: number | null;
  /** O próximo domingo, das 7h às 9h: quando há parada do SVRS, ela costuma ser aí. */
  svrsWindow: {
    start: string;
    end: string;
    /** O que o portal diz desse domingo; `null` sem leitura recente. */
    portal: { status: 'clear' | 'notice'; text: string } | null;
  };
  entries: AgendaEntry[];
  /** Notas sem data adiante na tabela, mas com aviso recente do portal que muda as datas. */
  noticed: (AgendaNote & { notice: AgendaNotice })[];
  /** Notas recentes cujas datas o monitor não leu: podem ter data marcada. */
  unread: AgendaNote[];
  warnings: string[];
}

export const brasiliaDay = (ms: number): string =>
  new Date(ms - OFFSET_MS).toISOString().slice(0, 10);

function outageSpan(outage: Pick<Outage, 'date' | 'start' | 'end'>): {
  start: number;
  end: number;
} {
  const midnight = Date.parse(`${outage.date}T00:00:00Z`) + OFFSET_MS;
  return {
    start: outage.start ? Date.parse(outage.start) : midnight,
    end: outage.end ? Date.parse(outage.end) : midnight + DAY_MS,
  };
}

/** A janela de domingo, das 7h às 9h: a de hoje, se não acabou, ou a próxima. */
export function nextSvrsWindow(now: number): { sunday: string; start: number; end: number } {
  const at = (ms: number) => {
    const sunday = brasiliaDay(ms);
    const midnight = Date.parse(`${sunday}T00:00:00Z`) + OFFSET_MS;
    return { sunday, start: midnight + 7 * HOUR_MS, end: midnight + 9 * HOUR_MS };
  };
  const weekday = new Date(now - OFFSET_MS).getUTCDay();
  const window = at(now + ((7 - weekday) % 7) * DAY_MS);
  return now < window.end ? window : at(window.start + 7 * DAY_MS);
}

function svrsWindow(file: MaintenanceFile, now: number): AgendaView['svrsWindow'] {
  const { sunday, start, end } = nextSvrsWindow(now);
  const read =
    file.window?.sunday === sunday && Math.abs(now - Date.parse(file.window.readAt)) <= FRESH_MS
      ? file.window
      : null;
  // Com uma parada anunciada nesse horário, o "não há manutenção" do quadro não vale.
  const announced = file.outages.some((outage) => {
    const span = outageSpan(outage);
    return span.start < end && span.end > start;
  });
  const portal =
    read && !(read.status === 'clear' && announced)
      ? { status: read.status, text: read.text }
      : null;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), portal };
}

const noticeOf = ({ title, publishedAt, link }: Publication): AgendaNotice => ({
  title,
  publishedAt,
  link,
});

const noteOf = (item: Publication): AgendaNote => ({
  title: item.title,
  documents: documentsOf(item),
  link: item.link,
});

/** As datas de uma nota, uma entrada por ambiente e dia. */
function noteDates(item: Publication, items: readonly Publication[]): AgendaDate[] {
  const version = noteVersion(item.title);
  const plain = (value: string) => value.replace(/\s/g, '').toLowerCase();
  const notice = laterNotice(item, items);
  const entries = new Map<string, AgendaDate>();
  for (const row of item.rollout ?? []) {
    const older = version !== '' && plain(row.version) !== plain(version);
    for (const type of ['homologation', 'production'] as const) {
      const date = onlyDate(row[type]);
      if (!date) continue;
      const known = entries.get(`${type}|${date}`);
      entries.set(`${type}|${date}`, {
        type,
        date,
        until: (known?.until ?? true) && /^at[ée](?!\p{L})/iu.test(row[type]!),
        documents: documentsOf(item),
        note: noteNumber(item.title),
        version: version || null,
        scopes: [...(known?.scopes ?? []), ...(row.scope ? [row.scope] : [])],
        title: item.title,
        link: item.link,
        older: (known?.older ?? true) && older,
        notice: notice && noticeOf(notice),
      });
    }
  }
  return [...entries.values()];
}

/** As notas da NFC-e saem na lista da NF-e, só com a NF-e, e valem para as duas. */
const documentsOf = ({ documents }: Pick<Publication, 'documents'>): string[] =>
  documents.includes('NFe') && !documents.includes('NFCe')
    ? documents.flatMap((d) => (d === 'NFe' ? ['NFe', 'NFCe'] : [d]))
    : documents;

/** As datas de obrigatoriedade: do mesmo assunto, vale o ato mais novo. */
function obligations(items: readonly Publication[]): AgendaDate[] {
  const latest = new Map<string, { date: string; item: Publication }>();
  for (const item of items) {
    for (const { what, date } of item.deadlines) {
      const known = latest.get(what);
      if (known && (known.item.publishedAt ?? '') >= (item.publishedAt ?? '')) continue;
      latest.set(what, { date, item });
    }
  }
  return [...latest].map(([what, { date, item }]) => ({
    type: 'obligation',
    date,
    until: false,
    documents: documentsOf(item),
    note: null,
    version: null,
    scopes: [what],
    title: item.title,
    link: item.link,
    older: false,
    notice: null,
  }));
}

/** Há uma data nesta nota que ainda importa e que não deu para ler? */
function isUnread({ rollout }: Publication, today: string): boolean {
  if (!rollout || rollout.length === 0) return true;
  return rollout.some((row, i) =>
    [row.homologation, row.production].some((cell) =>
      isUnclear(cell, i === rollout.length - 1, today)
    )
  );
}

/** Junta as paradas do SVRS e as datas das notas, da mais perto para a mais longe. */
export function agendaView(
  maintenance: MaintenanceFile,
  news: NewsFile,
  documents: readonly string[],
  days: number | null,
  now: number
): AgendaView {
  const today = brasiliaDay(now);
  const last = days === null ? null : brasiliaDay(now + days * DAY_MS);
  const asked = (docs: readonly string[]) =>
    documents.length === 0 || docs.some((d) => documents.includes(d));
  const inPeriod = (date: string) => last === null || date <= last.slice(0, date.length);
  const outages = maintenance.outages
    .filter((outage) => outageSpan(outage).end > now)
    // Sem documento no aviso, a parada pode ser de qualquer um: ela entra em todo filtro.
    .filter((outage) => outage.documents.length === 0 || asked(outage.documents))
    .map((outage): AgendaMaintenance => ({ type: 'maintenance', ...outage }));
  const notes = latestNotes(news.items).filter((item) => asked(documentsOf(item)));
  const dates = [
    ...notes.flatMap((item) => noteDates(item, news.items)),
    ...obligations(news.items).filter((entry) => asked(entry.documents)),
  ].filter((entry) => isAhead(entry.date, today));
  const entries = [...outages, ...dates]
    .filter(({ date }) => inPeriod(date))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.type === 'maintenance' && b.type === 'maintenance'
          ? outageSpan(a).start - outageSpan(b).start
          : 0)
    );
  const noticeSince = brasiliaDay(now - NOTICE_DAYS * DAY_MS);
  const noticed = notes.flatMap((item) => {
    const notice = item.rollout?.length ? laterNotice(item, news.items) : null;
    if (!notice || sortKey(notice) < noticeSince) return [];
    const ahead = noteDates(item, news.items).some(({ date }) => isAhead(date, today));
    return ahead ? [] : [{ item, notice }];
  });
  const unreadSince = brasiliaDay(now - UNREAD_MAX_AGE_DAYS * DAY_MS);
  const old = [maintenance.updatedAt, news.updatedAt].filter(
    // Data inválida também conta: não dá para saber se a leitura é recente.
    (at) => !(now - Date.parse(at) <= FRESH_MS)
  );
  const oldest = old.sort()[0];
  const note = oldest === undefined ? null : staleNote(oldest, now);
  return {
    maintenanceReadAt: maintenance.updatedAt,
    notesReadAt: news.updatedAt,
    stale: old.length > 0,
    documents,
    days,
    svrsWindow: svrsWindow(maintenance, now),
    entries,
    noticed: noticed.map(({ item, notice }) => ({ ...noteOf(item), notice: noticeOf(notice) })),
    unread: notes
      .filter(
        (item) =>
          sortKey(item) >= unreadSince &&
          isUnread(item, today) &&
          !noticed.some((known) => known.item === item)
      )
      .map(noteOf),
    warnings: note ? [note] : [],
  };
}

// ---------------------------------------------------------------- texto

const TYPE_LABEL: Record<AgendaEntry['type'], string> = {
  maintenance: 'Parada do SVRS',
  homologation: 'Homologação',
  production: 'Produção',
  obligation: 'Obrigatório',
};

const hourText = (iso: string): string =>
  new Date(Date.parse(iso) - OFFSET_MS).toISOString().slice(11, 16);

function dateText(date: string): string {
  const [y, m, d] = date.split('-');
  return d ? `${d}/${m}/${y}` : `${m}/${y}`;
}

/** Quanto falta: "hoje", "amanhã", "em 12 dias"; só com o mês, vazio. */
function leftText(date: string, today: string): string {
  if (date.length !== 10) return '';
  const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
  if (days < 0) return ' (em andamento)';
  return days === 0 ? ' (hoje)' : days === 1 ? ' (amanhã)' : ` (em ${days} dias)`;
}

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

function whenText(outage: AgendaMaintenance): string {
  if (!outage.start) return ', sem horário claro no aviso';
  return outage.end
    ? `, das ${hourText(outage.start)} às ${hourText(outage.end)}`
    : `, a partir das ${hourText(outage.start)}`;
}

function noticeText({ title, publishedAt, link }: AgendaNotice): string {
  const on = publishedAt ? ` de ${dateText(publishedAt)}` : '';
  return `Um aviso${on} mexe nas datas desta nota: ${cut(title, 160)}${link ? ` (${link})` : ''}`;
}

function entryLines(entry: AgendaEntry, today: string): string[] {
  const docs = entry.documents.map(docLabel).join(', ');
  const until = entry.type !== 'maintenance' && entry.until ? 'até ' : '';
  const hours = entry.type === 'maintenance' ? whenText(entry) : '';
  const head =
    `  ${until}${dateText(entry.date)}${hours}${leftText(entry.date, today)}` +
    ` · ${TYPE_LABEL[entry.type]}${docs ? ` · ${docs}` : ''}`;
  const lines: string[] = [];
  if (entry.type === 'maintenance') {
    lines.push(`${head}: ${cut(entry.title, 160)}`);
  } else if (entry.note) {
    lines.push(`${head} · NT ${entry.note}${entry.version ? ` v${entry.version}` : ''}`);
  } else {
    lines.push(
      `${head} · ${cut(entry.type === 'obligation' ? entry.scopes[0]! : entry.title, 160)}`
    );
  }
  if (entry.type !== 'maintenance') {
    if (entry.type !== 'obligation' && entry.scopes.length > 0) {
      lines.push(`    ${cut(entry.scopes.join('; '), 240)}`);
    }
    if (entry.older) {
      lines.push('    A data está na linha de uma versão anterior da nota: confira no PDF.');
    }
    if (entry.notice) lines.push(`    ${noticeText(entry.notice)}`);
  }
  if (entry.link) lines.push(`    ${entry.link}`);
  return lines;
}

function windowText({ start, portal }: AgendaView['svrsWindow']): string {
  const when = `Próxima janela do SVRS: domingo, ${dateText(brasiliaDay(Date.parse(start)))}, das 7h às 9h`;
  if (portal?.status === 'clear') return `${when}. O portal diz que não há manutenção prevista.`;
  if (portal) return `${when}. O portal diz: "${cut(portal.text, 200)}"`;
  return `${when}. Nem todo domingo tem parada.`;
}

export function formatAgenda(view: AgendaView, now: number): string {
  const docs = view.documents.length
    ? view.documents.map(docLabel).join(', ')
    : 'todos os documentos';
  const readAt = [view.maintenanceReadAt, view.notesReadAt].sort()[0]!;
  const stamp = updatedAt(readAt);
  const period =
    view.days === null ? '' : view.days === 1 ? ' até amanhã' : ` nos próximos ${view.days} dias`;
  const lines = [
    `Agenda da SEFAZ (${docs})${stamp ? ` · ${stamp}` : ''}`,
    ...view.warnings,
    windowText(view.svrsWindow),
  ];
  if (view.entries.length === 0) {
    lines.push(`Nenhuma parada anunciada nem data de Nota Técnica marcada${period}.`);
  }
  const today = brasiliaDay(now);
  for (const entry of view.entries) lines.push(...entryLines(entry, today));
  const noteLine = ({ title, documents, link }: AgendaNote): string =>
    `  ${[documents.map(docLabel).join(', '), cut(title, 160), link].filter(Boolean).join(' · ')}`;
  if (view.noticed.length > 0) {
    lines.push('Notas Técnicas sem data adiante, mas com aviso recente do portal sobre as datas:');
    for (const note of view.noticed) lines.push(noteLine(note), `    ${noticeText(note.notice)}`);
  }
  if (view.unread.length > 0) {
    lines.push('Notas Técnicas com datas que o monitor não leu; confira no PDF:');
    for (const note of view.unread) lines.push(noteLine(note));
  }
  return lines.join('\n');
}
