import { DocumentType } from '@monitor-sefaz/catalog';
import {
  brasiliaDay,
  brasiliaTime,
  type MaintenanceNoticeDTO,
  type PlannedOutageDTO,
} from '@monitor-sefaz/contracts';
import type { SvrsPublication } from '@monitor-sefaz/core';
import { detectDocuments } from './news.js';

/**
 * Lê data, início e fim de uma parada no texto de um aviso do SVRS. O texto é livre,
 * então a regra é não adivinhar: a data só vale por extenso (dia, mês e ano), na frase
 * que fala da parada, e qualquer coisa ambígua devolve o aviso sem data. Quem lê vê o
 * título com o link.
 */

/** O aviso fala de parada ou manutenção de um ambiente. */
const ABOUT =
  /manuten[çc](?:[ãa]o|[õo]es)(?! d[aeo]s? (?:datas?|prazos?|calend|cronogr|vig|regras?))|\bparadas?\b|paralisa|indispon[ií]|instabil|fora do ar|interrup/i;

/**
 * A frase da data precisa falar da parada em si. "Manutenção" sozinha não basta: um
 * aviso sobre "a manutenção da data de 04/01/2027" não anuncia parada nenhuma.
 */
const OUTAGE =
  /\bparadas?\b|paralisa|indispon[ií]|instabil|fora do ar|interrup|manuten[çc](?:[ãa]o|[õo]es) (?:program|prevent|emerg|planej|n[oa]s? |d[eo]s? (?:ambiente|sistema|banco|infra|data ?center|servi))/i;

/** Nega, desmarca ou conta algo que já passou: a data do texto não é a de uma parada certa. */
const DOUBT = new RegExp(
  [
    'não (?:haver[áa]|h[áa]\\b|afeta|impacta|ocorrer[áa]|causar|implica|ser[áa] (?:mais )?(?:realizad|executad))',
    'sem (?:impacto|indisponibilidade|interrup|parada)',
    '\\b(?:ocorreu|ocorreram|houve)\\b',
    '\\b(?:foi|foram|está|estão|já) (?:\\S+ )?(?:realizad|executad|normaliz|restabelec|conclu|encerr|prorrog)',
  ].join('|'),
  'i'
);

/** Desmarca ou muda a data de uma parada anunciada antes. */
const CALLED_OFF =
  /\bcancelad[ao]|cancelamento d[ae] (?:parada|manuten|janela)|\badiad[ao]|\badiamento|remarca|reagenda|desmarcad|antecipad[ao]|(?:parada|manuten[çc][ãa]o)(?: \S+){0,3} (?:está |foi |fica )?suspens/i;

/** "NFe e NFCe não serão afetadas pela manutenção": os documentos da frase ficam de fora. */
const UNAFFECTED = /não ser(?:á|ão) (?:afetad|impactad)/i;

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const MONTH = `(?:${MONTHS.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join('|')}|marco)`;
const DATE_SEP = '\\s?(?:[/-]|\\sde\\s)\\s?';
const FULL_DATE = new RegExp(
  `(?<![\\d/])(\\d{1,2})º?${DATE_SEP}(\\d{1,2}|${MONTH})${DATE_SEP}(\\d{4})(?!\\d)`,
  'gi'
);
/** Uma data sem o ano ou sem o mês, que sobra depois de tirar as completas. */
const PARTIAL_DATE = new RegExp(
  `(?<![\\d/.])\\d{1,2}/\\d{1,2}(?![\\d.])|\\bdias? \\d|\\d{1,2}º? de ${MONTH}|(?<![\\d:h])\\d{1,2}\\s*(?:,|e|a|à|ao|até)\\s*§`,
  'i'
);
/** Um prazo ou um começo sem fim ("até 05/11/2018"): a data não é a da parada. */
const OPEN_DATE = /\b(?:até|desde|após|antes de|a partir de)(?: o)?(?: dia)?\s*§/i;
/** Marca de uma data completa no texto, para olhar o que está em volta dela. */
const MARK = '§';

/** "07h", "7h30", "07:00", "07 h", "24hs", "7 horas". */
const TIME =
  '(\\d{1,2})(?:\\s?:\\s?(\\d{2})(?:\\s?h(?:rs?|s|oras?)?)?|h(\\d{2})(?:min)?|\\s?h(?:rs?|s|oras?)?)(?![\\wà-ú])(?:\\s?da\\s(manhã|tarde|noite|madrugada))?';
const TIME_RE = new RegExp(`^${TIME}$`, 'i');
const TIME_SRC = TIME.replace(/\((?!\?)/g, '(?:');
const RANGE = new RegExp(
  `(?<![\\d:])(\\d{1,2}|${TIME_SRC})\\s*(?:-|–|às|as|à|a|até(?: [àa]s| a)?|e(?: [àa]s)?)\\s*(${TIME_SRC})`,
  'gi'
);
const START = new RegExp(
  `(?<!até )(?<!horário )(?<![\\wà-ú])(?:às|as|à|a partir (?:d[ae]s? |de )?|das|desde as|por volta das)\\s*(${TIME_SRC})`,
  'gi'
);
/** O horário solto é o do fim, e não o do começo. */
const ONLY_END = /t[ée]rmino|retorno|conclusão|encerramento|\bfim\b|\baté\b/i;

/** Uma parada que começa num dia e acaba em outro, com o dia dito dos dois lados. */
const SPAN_TIME_FIRST = new RegExp(
  `(${TIME_SRC})[^§\\d,]{0,12}§\\s*(?:às|as|à|a|até)[^§\\d,]{0,8}(${TIME_SRC})[^§\\d,]{0,12}§`,
  'i'
);
const SPAN_DATE_FIRST = new RegExp(
  `§[^§\\d]{0,10}?(${TIME_SRC})\\s*(?:às|as|à|a|ao|até)\\s[^§\\d,]{0,12}§[^§\\d]{0,10}?(${TIME_SRC})`,
  'i'
);

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  uma: 1,
  um: 1,
  duas: 2,
  dois: 2,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
};
/** "com duração de até 2 horas", "não deverá durar mais que cinco (5) minutos". */
const DURATION = new RegExp(
  `dura(?:ção|r)(?:[^\\d.]{0,40}?(\\d{1,3})(?:\\s?\\([^)]*\\)|\\))?|[^\\d.]{0,30}?\\s(${Object.keys(NUMBER_WORDS).join('|')}))\\s?(horas?|hs?|minutos?|min)(?![\\wà-ú])(\\s?e\\s(?:\\d|meia|\\w+ minutos))?`,
  'i'
);

/** Uma data completa que não existe no calendário (31/02) não vale. */
function toDay(day: string, month: string, year: string): string | null {
  const index = /^\d/.test(month)
    ? Number(month)
    : MONTHS.findIndex((m) => m.startsWith(month.slice(0, 3).toLowerCase())) + 1;
  const iso = `${year}-${String(index).padStart(2, '0')}-${day.padStart(2, '0')}`;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(iso) ? iso : null;
}

/** Minutos desde a meia-noite, ou `null` se a hora não existe. */
function toMinutes(text: string): number | null {
  const match = TIME_RE.exec(text.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? match[3] ?? 0);
  const period = match[4]?.toLowerCase();
  if ((period === 'tarde' || period === 'noite') && hour < 12) hour += 12;
  if (minute > 59 || hour * 60 + minute > 24 * 60) return null;
  return hour * 60 + minute;
}

interface Hours {
  readonly start: number;
  /** Minutos desde a meia-noite do dia do início; passa de 24h quando vira o dia. */
  readonly end: number | null;
}

/** O único horário que as frases dizem; `null` quando não há um, ou há mais de um. */
function readHours(sentences: readonly string[]): Hours | null | 'conflict' {
  const ranges = new Map<string, Hours>();
  const starts = new Set<number>();
  let duration: number | null = null;
  let onlyEnd = false;
  for (const sentence of sentences) {
    let rest = sentence;
    const length = DURATION.exec(rest);
    if (length) {
      const amount = Number(length[1] ?? NUMBER_WORDS[length[2]!.toLowerCase()]);
      // "2 horas e 30 minutos": a conta ficaria errada, e o fim fica sem hora.
      if (!length[4]) duration = amount * (/^h/i.test(length[3]!) ? 60 : 1);
      rest = rest.replace(length[0], ' ');
    }
    rest = rest.replace(RANGE, (whole, from: string, to: string) => {
      const start = toMinutes(/\D/.test(from) ? from : `${from}h`);
      let end = toMinutes(to);
      if (start === null || end === null) return whole;
      if (end <= start) end += 24 * 60;
      ranges.set(`${start}-${end}`, { start, end });
      return ' ';
    });
    for (const match of rest.matchAll(START)) {
      const start = toMinutes(match[1]!);
      if (start === null) return 'conflict';
      if (ONLY_END.test(rest.slice(Math.max(0, match.index - 40), match.index))) onlyEnd = true;
      starts.add(start);
    }
  }
  if (ranges.size + starts.size === 0) return null;
  if (ranges.size === 1) {
    const [range] = ranges.values();
    return [...starts].every((start) => start === range!.start) ? range! : 'conflict';
  }
  if (ranges.size > 1 || starts.size !== 1 || onlyEnd) return 'conflict';
  const [start] = starts;
  return { start: start!, end: duration === null ? null : start! + duration };
}

interface Schedule {
  readonly date: string;
  readonly start: string | null;
  readonly end: string | null;
}

const iso = (day: string, minutes: number): string =>
  new Date(brasiliaTime(day, 0, minutes)).toISOString();

/** As datas completas de uma frase, e a frase com uma marca no lugar de cada uma. */
function markDates(sentence: string): { days: (string | null)[]; marked: string } {
  const days: (string | null)[] = [];
  const marked = sentence.replace(FULL_DATE, (_, d: string, m: string, y: string) => {
    days.push(toDay(d, m, y));
    return MARK;
  });
  return { days, marked };
}

/** As paradas que o texto marca, ou `null` quando ele não permite dizer. */
function readSchedule(sentences: readonly string[]): Schedule[] | null {
  const dated = sentences
    .filter((s) => OUTAGE.test(s))
    .map(markDates)
    .filter((s) => s.days.length > 0);
  // O título pode trazer a data, e o corpo dizer só "nesses dias".
  const first = dated[0];
  if (!first) return null;
  const partial = dated.some(
    ({ days, marked }) => days.includes(null) || PARTIAL_DATE.test(marked)
  );
  if (partial) return null;
  const key = (days: readonly (string | null)[]) => [...new Set(days)].sort().join();
  if (dated.some(({ days }) => key(days) !== key(first.days))) return null;
  const days = [...new Set(first.days)].sort() as string[];

  if (days.length === 2) {
    for (const { marked, days: found } of dated) {
      const span = SPAN_TIME_FIRST.exec(marked) ?? SPAN_DATE_FIRST.exec(marked);
      const start = span && toMinutes(span[1]!);
      const end = span && toMinutes(span[2]!);
      if (typeof start !== 'number' || typeof end !== 'number') continue;
      if (found[0]! >= found[1]!) return null;
      return [{ date: found[0]!, start: iso(found[0]!, start), end: iso(found[1]!, end) }];
    }
  }
  // Mais de uma data só vale numa lista ("26/05/2019, 02/06/2019 e 09/06/2019"): "de
  // 10/01/2027 a 12/01/2027" é um período, e o texto não diz se a parada é contínua.
  const isList = ({ marked, days: found }: (typeof dated)[number]) =>
    found.length === 1 ||
    (/§(?:\s*(?:,|\be\b)\s*§)+/i.exec(marked)?.[0].match(/§/g)?.length === found.length &&
      !/\bentre(?: os dias)?\s*§/i.test(marked));
  if (!dated.every(isList) || dated.some((s) => OPEN_DATE.test(s.marked))) return null;

  let hours = readHours(dated.map((s) => s.marked));
  hours ??= readHours(sentences.filter((s) => ABOUT.test(s)).map((s) => markDates(s).marked));
  return days.map((day) => {
    if (hours === null || hours === 'conflict') return { date: day, start: null, end: null };
    const start = iso(day, hours.start);
    return {
      // "Às 24h do dia 8" já é dia 9.
      date: brasiliaDay(Date.parse(start)),
      start,
      end: hours.end === null ? null : iso(day, hours.end),
    };
  });
}

/** Até quando antes da parada um aviso faz sentido; mais que isso é outra data. */
const MAX_AHEAD_DAYS = 180;

const daysAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** Tamanho do texto do aviso guardado com a parada. */
const TEXT_MAX = 600;
const TITLE_MAX = 200;

export interface ReadNotices {
  readonly outages: PlannedOutageDTO[];
  readonly notices: MaintenanceNoticeDTO[];
}

/** O título e as frases do texto. O fim de um parágrafo pode vir colado no seguinte. */
const sentencesOf = (entry: SvrsPublication): string[] =>
  [entry.title, ...entry.summary.split(/[.!?](?=\s|[A-ZÀ-Ú]|$)/)].map((s) => s.trim());

/**
 * Separa os avisos de uma página nas paradas com data e nos avisos de manutenção sem
 * data segura. O que não fala de parada nem de manutenção fica de fora. `document` é o
 * da página, para o aviso que não cita nenhum.
 */
export function readOutages(
  entries: readonly SvrsPublication[],
  document: DocumentType
): ReadNotices {
  const outages: PlannedOutageDTO[] = [];
  const notices: MaintenanceNoticeDTO[] = [];
  const calledOff: { days: string[]; publishedAt: string }[] = [];

  for (const entry of entries) {
    const { publishedAt } = entry;
    const all = sentencesOf(entry);
    if (publishedAt === null || !all.some((s) => ABOUT.test(s))) continue;
    const sentences = all.filter((s) => !UNAFFECTED.test(s));
    const about = sentences.filter((s) => ABOUT.test(s));

    const own = detectDocuments(about.filter((s) => FULL_DATE_ONCE.test(s)).join('. '));
    const cited = own.length > 0 ? own : detectDocuments(sentences.join('. '));
    const notice: MaintenanceNoticeDTO = {
      title: cut(entry.title, TITLE_MAX),
      link: entry.link,
      agency: entry.agency,
      documents: cited.length > 0 ? cited : [document],
      publishedAt,
    };

    const off = about.filter((s) => CALLED_OFF.test(s));
    if (off.length > 0) {
      const days = sentences.flatMap((s) => markDates(s).days).filter((d) => d !== null);
      calledOff.push({ days, publishedAt });
      notices.push(notice);
      continue;
    }
    const onlyTest = /homologa/i.test(about.join(' ')) && !/produ[çc]/i.test(about.join(' '));
    const schedule = onlyTest || about.some((s) => DOUBT.test(s)) ? null : readSchedule(sentences);
    const latest = daysAfter(publishedAt, MAX_AHEAD_DAYS);
    if (!schedule || schedule.some(({ date }) => date < publishedAt || date > latest)) {
      notices.push(notice);
      continue;
    }
    for (const { date, start, end } of schedule) {
      outages.push({
        id: `${noticeNumber(entry)}-${date.replace(/-/g, '')}`,
        ...notice,
        text: cut(entry.summary, TEXT_MAX),
        date,
        start,
        end,
      });
    }
  }

  // A parada desmarcada por um aviso mais novo da mesma página volta a ser só um aviso.
  // Sem dizer qual, o cancelamento põe em dúvida todas as anteriores.
  const isOff = (outage: PlannedOutageDTO): boolean =>
    calledOff.some(
      ({ days, publishedAt }) =>
        outage.publishedAt <= publishedAt && (days.length === 0 || days.includes(outage.date))
    );
  for (const { title, link, agency, documents, publishedAt } of outages.filter(isOff)) {
    if (!notices.some((n) => n.title === title && n.link === link)) {
      notices.push({ title, link, agency, documents, publishedAt });
    }
  }
  return { outages: outages.filter((o) => !isOff(o)), notices };
}

/** Sem o `g` de `FULL_DATE`, que guarda posição entre dois `test`. */
const FULL_DATE_ONCE = new RegExp(FULL_DATE.source, 'i');

/** O número do aviso no portal, do link; sem ele, um resumo do título. */
function noticeNumber(entry: SvrsPublication): string {
  const number = /\/(\d+)$/.exec(entry.link ?? '')?.[1];
  if (number) return number;
  let hash = 0;
  for (const char of entry.title) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return `${entry.publishedAt?.replace(/-/g, '')}-${hash.toString(36)}`;
}
