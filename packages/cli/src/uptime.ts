import { staleNote, updatedAt } from './format.js';
import {
  DOC_ORDER,
  UFS,
  docLabel,
  fetchSiteText,
  isStale,
  lacksReading,
  unreadIn,
} from './status.js';
import type { UnreadGap } from './status.js';

/**
 * A disponibilidade de um mês ou dos últimos dias, tirada do `uptime-daily.json` do site. As
 * contas são cópias das do `@monitor-sefaz/contracts` (`uptimePeriod`, `monthPeriod`,
 * `lastDaysPeriod` e `uptimeDay`), para o CLI não ter dependências; um teste compara as duas
 * com os mesmos dados. É a conta do relatório do site e do `/api/v1/uptime`.
 */

/** Dias que o site guarda (`UPTIME_DAILY_RETENTION_DAYS` do contracts; um teste compara). */
export const UPTIME_MAX_DAYS = 200;

/** `[leiturasNoAr, leiturasComDado]` de um serviço num dia. */
export type UptimeCounter = [number, number];

export interface UptimeDaily {
  /** Instante da última coleta incorporada. */
  updatedAt: string;
  /** `{ "2026-12-15": { "NFe:SP": [287, 288] } }`, dias no horário de Brasília. */
  days: Record<string, Record<string, UptimeCounter>>;
}

export interface ServiceUptime {
  id: string;
  document: string;
  uf: string;
  /** Leituras no ar, contando a contingência. */
  up: number;
  /** Leituras com dado: a que falhou não entra na conta. */
  total: number;
  /** De 0 a 100, com duas casas cortadas: com uma leitura fora do ar, nunca dá 100. */
  percent: number;
  /** Dias do período em que o serviço teve leitura. */
  days: number;
}

/** A mesma resposta do `/api/v1/uptime`. */
export interface UptimePeriod {
  from: string;
  to: string;
  /** Todo dia de `from` a `to` tem medida. */
  complete: boolean;
  /** O primeiro dia medido que o site ainda guarda. */
  since: string;
  updatedAt: string;
  /** Só os serviços com leitura no período. */
  services: ServiceUptime[];
}

/**
 * As UFs na ordem do catalog (`ALL_UFS`), que é a ordem dos serviços na API: o AP vem antes do
 * AM. Copiada para o CLI não ter dependências; um teste compara as duas.
 */
export const CATALOG_UFS: readonly string[] =
  'AC AL AP AM BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');

const DAY_MS = 86_400_000;
const dayNumber = (value: string): number => Date.parse(`${value}T00:00:00Z`) / DAY_MS;
const dayAt = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);

const brasiliaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Dia `AAAA-MM-DD` de um instante, no horário de Brasília. */
export function uptimeDay(at: string | number): string {
  return brasiliaDay.format(new Date(at));
}

/** O período de um mês (`AAAA-MM`), até `today` se ele não acabou. */
export function monthPeriod(month: string, today: string): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number);
  const last = dayAt(Date.UTC(year!, m!, 0) / DAY_MS);
  return { from: `${month}-01`, to: last > today && today >= `${month}-01` ? today : last };
}

/** Os últimos `days` dias, contando `today`. */
export function lastDaysPeriod(days: number, today: string): { from: string; to: string } {
  return { from: dayAt(dayNumber(today) - days + 1), to: today };
}

/** Os dias com alguma medida, em ordem. */
function measuredDays(daily: UptimeDaily): string[] {
  return Object.keys(daily.days)
    .filter((d) => Object.keys(daily.days[d]!).length > 0)
    .sort();
}

/**
 * A disponibilidade dos serviços que `matches` aceita, de `from` a `to` (inclusive). `null`
 * quando nenhum dia do período foi medido.
 */
export function uptimePeriod(
  daily: UptimeDaily,
  { from, to }: { readonly from: string; readonly to: string },
  matches: (id: string) => boolean = () => true
): UptimePeriod | null {
  const measured = measuredDays(daily);
  const inside = measured.filter((d) => d >= from && d <= to);
  if (inside.length === 0) return null;
  const asked = DOC_ORDER.flatMap((document) =>
    CATALOG_UFS.map((uf) => ({ id: `${document}:${uf}`, document, uf }))
  )
    .filter(({ id }) => matches(id))
    .map((service) => ({ ...service, up: 0, total: 0, days: 0 }));
  for (const d of inside) {
    const counters = daily.days[d]!;
    for (const service of asked) {
      const counter = counters[service.id];
      if (!counter || counter[1] === 0) continue;
      service.up += counter[0];
      service.total += counter[1];
      service.days += 1;
    }
  }
  return {
    from,
    to,
    complete: inside.length === dayNumber(to) - dayNumber(from) + 1,
    since: measured[0]!,
    updatedAt: daily.updatedAt,
    services: asked
      .filter(({ total }) => total > 0)
      .map((s) => ({ ...s, percent: Math.floor((s.up * 10_000) / s.total) / 100 })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDay(value: string): boolean {
  const number = dayNumber(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(number) && dayAt(number) === value;
}

function isCounter(value: unknown): value is UptimeCounter {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isInteger(value[0]) &&
    Number.isInteger(value[1]) &&
    value[0] >= 0 &&
    value[0] <= value[1]
  );
}

function invalidDaily(): never {
  // Pular um contador estranho mudaria a porcentagem sem ninguém saber.
  throw new Error('o uptime-daily.json veio num formato inesperado');
}

/** Lê o mesmo arquivo do relatório mensal do site. */
export async function fetchUptimeDaily(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<UptimeDaily> {
  let raw: unknown;
  const text = await fetchSiteText(siteUrl, 'data/uptime-daily.json', fetchImpl);
  try {
    raw = JSON.parse(text);
  } catch {
    return invalidDaily();
  }
  if (
    !isRecord(raw) ||
    raw.v !== 1 ||
    typeof raw.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(raw.updatedAt)) ||
    !isRecord(raw.days)
  ) {
    return invalidDaily();
  }
  const days: UptimeDaily['days'] = {};
  for (const [day, counters] of Object.entries(raw.days)) {
    if (!isDay(day) || !isRecord(counters)) return invalidDaily();
    if (!Object.values(counters).every(isCounter)) return invalidDaily();
    days[day] = counters as Record<string, UptimeCounter>;
  }
  return { updatedAt: raw.updatedAt, days };
}

export interface UptimeView {
  /** O mês pedido (`AAAA-MM`), ou `null` com `--days`. */
  month: string | null;
  /** Os dias pedidos, ou `null` com o mês. */
  days: number | null;
  ufs: readonly string[];
  documents: readonly string[];
  /** O primeiro e o último dia do período, em Brasília. O mês em andamento vai até hoje. */
  from: string;
  to: string;
  /** Todo dia do período tem medida. É o `complete` da API. */
  complete: boolean;
  /** O primeiro dia medido que o site guarda; `null` com o arquivo vazio. */
  since: string | null;
  updatedAt: string;
  /** A última coleta tem mais de 20 minutos e o período chega até ela. */
  stale: boolean;
  /** Dias do período, e quantos deles têm medida. */
  periodDays: number;
  measuredDays: number;
  /** O primeiro e o último dia medido dentro do período; `null` sem nenhum. */
  measuredFrom: string | null;
  measuredTo: string | null;
  /** Os mesmos `services` da API: só os que têm leitura no período. */
  services: ServiceUptime[];
  /** O que foi pedido e não teve leitura no período: fica fora da conta, não vira 0%. */
  unread: UnreadGap[];
  /** Falta algo para o número valer pelo período inteiro: medida, leitura ou coleta recente. */
  incomplete: boolean;
  warnings: string[];
}

/** "2026-12-05" → "05/12/2026". */
export function dayText(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

export function uptimeView(
  daily: UptimeDaily,
  ufs: readonly string[],
  documents: readonly string[],
  ask: { month: string } | { days: number },
  now: number
): UptimeView {
  const today = uptimeDay(now);
  const period = 'month' in ask ? monthPeriod(ask.month, today) : lastDaysPeriod(ask.days, today);
  const matches = (id: string) => {
    const [document, uf] = id.split(':');
    return (
      (!ufs.length || ufs.includes(uf!)) && (!documents.length || documents.includes(document!))
    );
  };
  const result = uptimePeriod(daily, period, matches);
  const measured = measuredDays(daily);
  const inside = measured.filter((d) => d >= period.from && d <= period.to);
  const services = result?.services ?? [];
  const stale = isStale(daily.updatedAt, now) && period.to >= uptimeDay(daily.updatedAt);
  const unread = result ? unreadIn(services, ufs, documents) : [];
  const warnings: string[] = [];
  const note = stale ? staleNote(daily.updatedAt, now) : null;
  if (note) warnings.push(note);
  const periodDays = dayNumber(period.to) - dayNumber(period.from) + 1;
  const range = `de ${dayText(period.from)} a ${dayText(period.to)}`;
  if (!result) {
    const kept = measured.length
      ? ` O site guarda medidas de ${dayText(measured[0]!)} a ${dayText(measured.at(-1)!)}.`
      : '';
    warnings.push(
      `Atenção: sem medida ${range}; não dá para dizer a disponibilidade desse período.${kept}`
    );
  } else if (!result.complete) {
    const first = inside[0]!;
    const last = inside.at(-1)!;
    const until = last < period.to ? ` até ${dayText(last)}` : '';
    warnings.push(
      `Atenção: período medido em parte: há medida em ${inside.length} dos ${periodDays} dias, ` +
        `desde ${dayText(first)}${until}. O número vale para os dias medidos, e não para o período inteiro.`
    );
  }
  return {
    month: 'month' in ask ? ask.month : null,
    days: 'days' in ask ? ask.days : null,
    ufs,
    documents,
    from: period.from,
    to: period.to,
    complete: result?.complete ?? false,
    since: measured[0] ?? null,
    updatedAt: daily.updatedAt,
    stale,
    periodDays,
    measuredDays: inside.length,
    measuredFrom: inside[0] ?? null,
    measuredTo: inside.at(-1) ?? null,
    services,
    unread,
    incomplete: !result || !result.complete || stale || lacksReading(services, ufs, documents),
    warnings,
  };
}

const monthName = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const count = new Intl.NumberFormat('pt-BR');
const percent2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "99,87%", como no relatório do site: o `percent` já vem cortado em duas casas. */
export function percentText(percent: number): string {
  return `${percent2.format(percent)}%`;
}

function periodText(view: UptimeView): string {
  const range = `de ${dayText(view.from)} a ${dayText(view.to)}`;
  if (view.month !== null) {
    const name = monthName.format(Date.parse(`${view.month}-01T12:00:00Z`));
    const running = view.to < monthPeriod(view.month, '9999-12-31').to ? ', até hoje' : '';
    return `${name}${running} (${range})`;
  }
  if (view.days === 1) return `hoje (${dayText(view.to)})`;
  return `últimos ${view.days} dias, contando hoje (${range})`;
}

/** "NFC-e, MDF-e em SP; NF3e em MT": os documentos que faltam nas mesmas UFs vão juntos. */
function unreadText(gaps: readonly UnreadGap[]): string {
  const byUfs = new Map<string, string[]>();
  for (const gap of gaps) {
    const where =
      gap.ufs.length === UFS.length ? `nas ${UFS.length} UFs` : `em ${gap.ufs.join(', ')}`;
    byUfs.set(where, [...(byUfs.get(where) ?? []), docLabel(gap.document)]);
  }
  return [...byUfs].map(([where, docs]) => `${docs.join(', ')} ${where}`).join('; ');
}

export function formatUptime(view: UptimeView): string {
  const ufs = view.ufs.length ? view.ufs.join(', ') : 'todas as UFs';
  const docs = view.documents.length
    ? view.documents.map(docLabel).join(', ')
    : 'todos os documentos';
  const stamp = updatedAt(view.updatedAt);
  const lines = [
    `Disponibilidade da SEFAZ (${ufs}; ${docs})${stamp ? ` · ${stamp}` : ''}`,
    `Período: ${periodText(view)}. Dias de Brasília.`,
    ...view.warnings,
  ];
  if (view.measuredDays === 0) return lines.join('\n');
  const labels = view.services.map((s) => `${docLabel(s.document)} em ${s.uf}`);
  const width = Math.max(0, ...labels.map((label) => label.length));
  view.services.forEach((s, i) => {
    const days = s.days < view.measuredDays ? `; em ${s.days} dos ${view.measuredDays} dias` : '';
    lines.push(
      `  ${labels[i]!.padEnd(width)}  ${percentText(s.percent).padStart(7)}  ` +
        `(${count.format(s.up)} de ${count.format(s.total)} leituras no ar${days})`
    );
  });
  if (view.unread.length) {
    lines.push(`  Sem leitura no período: ${unreadText(view.unread)}.`);
  }
  return lines.join('\n');
}
