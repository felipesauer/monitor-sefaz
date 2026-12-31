import { DocumentType } from '@monitor-sefaz/catalog';
import {
  SVRS_WINDOW,
  WINDOW_FRESH_MS,
  brasiliaDay,
  brasiliaTime,
  freshWindow,
  isWindowClear,
  maintenanceNoticeSchema,
  nextSvrsWindow,
  outageSpan,
  plannedOutageSchema,
  sundayWindowSchema,
  upcomingOutages,
  type MaintenanceFileDTO,
  type MaintenanceNoticeDTO,
  type PlannedOutageDTO,
  type SundayWindowDTO,
} from '@monitor-sefaz/contracts';
import { parseSvrsMaintenanceWindow, parseSvrsPublications } from '@monitor-sefaz/core';
import { NO_RETRY, parseRetryState, type NewsRetryState } from './newsRetry.js';
import { SVRS_PORTAL } from './newsSources.js';
import { readOutages } from './outageText.js';
import { isRecord, keepValid, loadStateFile, stringOr, type Warn } from './stateFile.js';
import type { CalendarChanges } from './svrsCalendar.js';

/**
 * As paradas que o SVRS anuncia: lê a página de avisos de cada documento e o quadro
 * "Janela de Manutenção" dela, e monta o `maintenance.json` e o que muda no calendário.
 * Aqui só há contas; a rede e os arquivos ficam no `collect-maintenance.ts`.
 */

/** Os arquivos dentro de `data/`: o que o site lê e a memória entre as rodadas. */
export const MAINTENANCE_FILE = 'maintenance.json';
export const MAINTENANCE_STATE_FILE = 'maintenance-state.json';

export interface NoticePage {
  readonly document: DocumentType;
  readonly url: string;
}

/** O nome de cada documento no endereço do portal. */
const PORTAL_PATH: Record<DocumentType, string> = {
  [DocumentType.NFe]: 'Nfe',
  [DocumentType.NFCe]: 'Nfce',
  [DocumentType.CTe]: 'Cte',
  [DocumentType.MDFe]: 'Mdfe',
  [DocumentType.DCe]: 'Dce',
  [DocumentType.BPe]: 'Bpe',
  [DocumentType.NFCom]: 'Nfcom',
  [DocumentType.NF3e]: 'Nf3e',
};

/** A página de avisos de cada documento do catálogo. */
export const NOTICE_PAGES: readonly NoticePage[] = Object.values(DocumentType).map((document) => ({
  document,
  url: `${SVRS_PORTAL}/${PORTAL_PATH[document]}/Avisos`,
}));

/** A última leitura de uma página. Se a próxima falhar, vale esta. */
export interface PageReading {
  readonly readAt: string;
  /** O texto do quadro; `null` quando a página não o tem. */
  readonly window: string | null;
  readonly outages: readonly PlannedOutageDTO[];
  readonly notices: readonly MaintenanceNoticeDTO[];
}

export interface MaintenanceState {
  /** Quando todas as páginas foram pedidas pela última vez. */
  readonly checkedAt: string;
  readonly retry: NewsRetryState;
  readonly pages: Readonly<Record<string, PageReading>>;
  readonly window: SundayWindowDTO | null;
  /** Os domingos que o portal desmentiu, para o calendário. */
  readonly cleared: CalendarChanges['cleared'];
}

export const emptyMaintenanceState = (): MaintenanceState => ({
  checkedAt: new Date(0).toISOString(),
  retry: NO_RETRY,
  pages: {},
  window: null,
  cleared: { sundays: [], changedAt: null },
});

const DAY_MS = 86_400_000;
/** Por quanto tempo um aviso sem data aparece: depois disso já não diz o que vem. */
const NOTICE_DAYS = 7;
/** Por quanto tempo uma parada que já passou continua no calendário de quem assinou. */
const PAST_OUTAGE_DAYS = 30;
/** Quantos domingos desmentidos o calendário guarda. */
const MAX_CLEARED = 26;
/** Tamanho do texto do quadro mostrado no site. */
const WINDOW_TEXT_MAX = 300;

/**
 * O que uma página diz. Sem nenhum aviso reconhecido é erro, e não "nenhuma parada":
 * quase sempre o portal devolveu outra página ou mudou de formato.
 */
export function readNoticePage(html: string, page: NoticePage, now: number): PageReading {
  const entries = parseSvrsPublications(html, page.url);
  if (entries.length === 0) throw new Error('nenhum aviso reconhecido na página');
  const { outages, notices } = readOutages(entries, page.document);
  return recent(
    {
      readAt: new Date(now).toISOString(),
      window: parseSvrsMaintenanceWindow(html),
      outages,
      notices,
    },
    now
  );
}

/** Só o que ainda interessa: a página traz os avisos desde 2017. */
function recent(reading: PageReading, now: number): PageReading {
  const firstOutage = brasiliaDay(now - PAST_OUTAGE_DAYS * DAY_MS);
  const firstNotice = brasiliaDay(now - NOTICE_DAYS * DAY_MS);
  return {
    ...reading,
    outages: reading.outages.filter((o) => o.date >= firstOutage),
    notices: reading.notices.filter((n) => n.publishedAt >= firstNotice),
  };
}

/** A única frase do quadro que o monitor conhece, sem acento, caixa nem pontuação no fim. */
const CLEAR_TEXT = 'nao ha manutencao prevista para o proximo domingo';

const isClearText = (text: string): boolean =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.!\s]+$/, '')
    .trim() === CLEAR_TEXT;

/**
 * O que os quadros lidos dizem do próximo domingo. O quadro é o mesmo em todas as
 * páginas; se uma delas disser outra coisa, é ela que vale. `null` sem leitura recente.
 */
export function readWindow(
  pages: MaintenanceState['pages'],
  previous: SundayWindowDTO | null,
  now: number
): SundayWindowDTO | null {
  const boxes = Object.values(pages)
    .flatMap((page) => (page.window === null ? [] : [{ text: page.window, readAt: page.readAt }]))
    .filter(({ readAt }) => Math.abs(now - Date.parse(readAt)) <= WINDOW_FRESH_MS)
    .sort((a, b) => b.readAt.localeCompare(a.readAt));
  const notice = boxes.find(({ text }) => !isClearText(text));
  const box = notice ?? boxes[0];
  if (!box) return null;

  const readAt = Date.parse(box.readAt);
  let { sunday } = nextSvrsWindow(readAt);
  // No próprio domingo, antes das 9h, "o próximo domingo" pode ser hoje ou o outro. A
  // frase só desmente a janela de hoje se o portal já dizia o mesmo na véspera.
  if (!notice && sunday === brasiliaDay(readAt)) {
    const confirmed = freshWindow({ ...EMPTY_FILE, window: previous }, sunday, readAt);
    if (confirmed?.status !== 'clear') {
      sunday = nextSvrsWindow(brasiliaTime(sunday, SVRS_WINDOW.endHour)).sunday;
    }
  }
  return {
    status: notice ? 'notice' : 'clear',
    text:
      box.text.length > WINDOW_TEXT_MAX
        ? `${box.text.slice(0, WINDOW_TEXT_MAX - 1).trimEnd()}…`
        : box.text,
    sunday,
    readAt: box.readAt,
  };
}

const EMPTY_FILE: MaintenanceFileDTO = {
  updatedAt: new Date(0).toISOString(),
  window: null,
  outages: [],
  notices: [],
};

export const titleKey = (title: string): string => title.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Junta o mesmo aviso publicado na página de mais de um documento, com números
 * diferentes. Fica o de menor número, para a chave não mudar de uma leitura para outra.
 */
function mergeSame<T extends MaintenanceNoticeDTO>(items: readonly T[], key: (item: T) => string) {
  const merged = new Map<string, T>();
  const number = (item: T) =>
    Number(/\/(\d+)$/.exec(item.link ?? '')?.[1] ?? Number.MAX_SAFE_INTEGER);
  for (const item of [...items].sort((a, b) => number(a) - number(b))) {
    const id = key(item);
    const known = merged.get(id);
    const all = new Set([...(known?.documents ?? []), ...item.documents]);
    merged.set(id, {
      ...(known ?? item),
      documents: Object.values(DocumentType).filter((doc) => all.has(doc)),
    });
  }
  return [...merged.values()];
}

/** Todas as paradas das páginas lidas, inclusive as que passaram há pouco. */
export function allOutages(pages: MaintenanceState['pages']): PlannedOutageDTO[] {
  return mergeSame(
    Object.values(pages).flatMap((page) => page.outages),
    (o) => [titleKey(o.title), o.publishedAt, o.date, o.start, o.end].join('|')
  ).sort((a, b) => outageSpan(a).start - outageSpan(b).start || a.id.localeCompare(b.id));
}

/** O `maintenance.json` a partir do que a coleta sabe. */
export function maintenanceFile(state: MaintenanceState, now: number): MaintenanceFileDTO {
  const pages = Object.values(state.pages).map((page) => recent(page, now));
  const notices = mergeSame(
    pages.flatMap((page) => page.notices),
    (n) => [titleKey(n.title), n.publishedAt].join('|')
  ).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title));
  return {
    updatedAt: pages.reduce((last, p) => (p.readAt > last ? p.readAt : last), EMPTY_FILE.updatedAt),
    window: state.window,
    outages: upcomingOutages(allOutages(state.pages), now),
    notices,
  };
}

/**
 * Quanto antes da janela a frase do portal vale para o calendário. O SVRS avisa as
 * manutenções pequenas "com até 36 horas de antecedência", e a agenda de quem assina
 * demora horas para reler o arquivo: tirar o domingo antes disso esconderia uma parada
 * anunciada na sexta.
 */
const CLEAR_FOR_CALENDAR_MS = 36 * 3_600_000;

/**
 * Os domingos que saem da série do calendário. Entra o próximo, quando o portal diz que
 * não há manutenção na véspera; sai se depois ele disser outra coisa. Os que já passaram
 * ficam, para o evento não reaparecer no passado.
 */
export function nextCleared(state: MaintenanceState, now: number): CalendarChanges['cleared'] {
  const { sunday, start } = nextSvrsWindow(now);
  const known = state.cleared;
  const listed = known.sundays.includes(sunday);
  const file = maintenanceFile(state, now);
  const window = freshWindow(file, sunday, now);
  if (!window) return known;
  const clear = isWindowClear(file, sunday, now);
  if (clear === listed) return known;
  if (clear && Date.parse(window.readAt) < start - CLEAR_FOR_CALENDAR_MS) return known;
  const sundays = clear
    ? [...known.sundays, sunday].slice(-MAX_CLEARED)
    : known.sundays.filter((day) => day !== sunday);
  return { sundays, changedAt: new Date(now).toISOString() };
}

/** O estado depois de ler as páginas que responderam. */
export function applyReadings(
  state: MaintenanceState,
  readings: Readonly<Record<string, PageReading>>,
  now: number
): MaintenanceState {
  const pages = Object.fromEntries(
    Object.entries({ ...state.pages, ...readings }).map(([doc, page]) => [doc, recent(page, now)])
  );
  const window = readWindow(pages, state.window, now) ?? state.window;
  const next = { ...state, pages, window };
  return { ...next, cleared: nextCleared(next, now) };
}

/** O que o calendário mostra além da série semanal. */
export function calendarChanges(state: MaintenanceState, now: number): CalendarChanges {
  const first = brasiliaDay(now - PAST_OUTAGE_DAYS * DAY_MS);
  return {
    outages: allOutages(state.pages).filter((outage) => outage.date >= first),
    cleared: state.cleared,
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Lê o estado gravado, descartando só o que está fora do formato. */
export function loadMaintenanceState(path: string, warn?: Warn): MaintenanceState {
  return loadStateFile(
    path,
    emptyMaintenanceState,
    (raw, dropped) => {
      const empty = emptyMaintenanceState();
      const pages: Record<string, PageReading> = {};
      for (const [document, page] of Object.entries(isRecord(raw.pages) ? raw.pages : {})) {
        if (!isRecord(page) || typeof page.readAt !== 'string') {
          dropped('página(s)', 1);
          continue;
        }
        const list = (value: unknown) => (Array.isArray(value) ? value : []);
        const outages = keepValid(plannedOutageSchema, list(page.outages));
        const notices = keepValid(maintenanceNoticeSchema, list(page.notices));
        dropped('aviso(s)', outages.dropped + notices.dropped);
        pages[document] = {
          readAt: page.readAt,
          window: typeof page.window === 'string' ? page.window : null,
          outages: outages.valid,
          notices: notices.valid,
        };
      }
      const window = sundayWindowSchema.safeParse(raw.window);
      const cleared = isRecord(raw.cleared) ? raw.cleared : {};
      return {
        checkedAt: stringOr(raw.checkedAt, empty.checkedAt),
        retry: parseRetryState(JSON.stringify(raw.retry ?? null)),
        pages,
        window: window.success ? window.data : null,
        cleared: {
          sundays: (Array.isArray(cleared.sundays) ? cleared.sundays : []).filter(
            (day): day is string => typeof day === 'string' && DAY.test(day)
          ),
          changedAt: typeof cleared.changedAt === 'string' ? cleared.changedAt : null,
        },
      };
    },
    warn
  );
}
