import { dayOf } from './changes.js';
import { DOCS, UFS } from './labels.js';
import type { MonthlyReport, UptimeCount, UptimeDaily } from './data.js';

/** As contas da `get_sefaz_uptime`: leituras no ar e leituras no total, por UF e documento. */

const DAY_MS = 86_400_000;

/** O primeiro dos últimos `days` dias, contando hoje. */
export function firstOfLastDays(now: number, days: number): string {
  // Meio-dia UTC: a conta em dias inteiros não cai na virada.
  const noon = Date.parse(`${dayOf(now)}T12:00:00Z`);
  return new Date(noon - (days - 1) * DAY_MS).toISOString().slice(0, 10);
}

export interface UptimeTotals {
  uptime: UptimeCount;
  /** Por documento, dentro do filtro de UF. */
  byDocument: Map<string, UptimeCount>;
  /** Por UF, dentro do filtro de documento. */
  byUf: Map<string, UptimeCount>;
  /** Dias com leitura dentro do filtro; `null` quando o relatório não diz. */
  days: number | null;
  firstDay: string | null;
  lastDay: string | null;
}

export interface UptimeFilter {
  uf: string | null;
  document: string | null;
}

function add(map: Map<string, UptimeCount>, key: string, up: number, total: number): void {
  const sum = map.get(key);
  if (sum) {
    sum[0] += up;
    sum[1] += total;
  } else {
    map.set(key, [up, total]);
  }
}

/** Par `[no ar, total]` que faz sentido; o resto é descartado. */
export function isUptimeCount(value: unknown): value is UptimeCount {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isInteger(value[0]) &&
    Number.isInteger(value[1]) &&
    value[0] >= 0 &&
    value[0] <= value[1]
  );
}

/**
 * Soma os dias de `from` a `to` (inclusive). Busca cada serviço pela chave, em vez de
 * percorrer e separar as de todos, e confere os contadores só aqui: no Worker são
 * 10 ms de CPU, e o arquivo cheio tem 200 dias com 216 serviços.
 */
export function sumDaily(
  daily: UptimeDaily,
  from: string,
  to: string,
  filter: UptimeFilter
): UptimeTotals {
  const services = DOCS.filter((d) => !filter.document || d === filter.document).flatMap(
    (document) =>
      UFS.filter((u) => !filter.uf || u === filter.uf).map((uf) => ({
        document,
        uf,
        id: `${document}:${uf}`,
        up: 0,
        total: 0,
      }))
  );
  const read: string[] = [];
  for (const day of Object.keys(daily.days)) {
    const counters = daily.days[day];
    if (!counters || day < from || day > to) continue;
    let any = false;
    for (const service of services) {
      const counter = counters[service.id];
      if (!isUptimeCount(counter) || counter[1] === 0) continue;
      service.up += counter[0];
      service.total += counter[1];
      any = true;
    }
    if (any) read.push(day);
  }
  read.sort();
  const uptime: UptimeCount = [0, 0];
  const byDocument = new Map<string, UptimeCount>();
  const byUf = new Map<string, UptimeCount>();
  for (const { document, uf, up, total } of services) {
    if (total === 0) continue;
    uptime[0] += up;
    uptime[1] += total;
    add(byDocument, document, up, total);
    add(byUf, uf, up, total);
  }
  return {
    uptime,
    byDocument,
    byUf,
    days: read.length,
    firstDay: read[0] ?? null,
    lastDay: read[read.length - 1] ?? null,
  };
}

/** As mesmas somas, tiradas do relatório de um mês fechado. */
export function fromReport(report: MonthlyReport, filter: UptimeFilter): UptimeTotals {
  const byUf = new Map<string, UptimeCount>();
  for (const row of report.ufs) {
    const count = filter.document ? row.documents[filter.document] : row.uptime;
    if (count && count[1] > 0 && (!filter.uf || row.uf === filter.uf)) byUf.set(row.uf, count);
  }
  const documents = filter.uf
    ? (report.ufs.find((row) => row.uf === filter.uf)?.documents ?? {})
    : report.documents;
  const byDocument = new Map(
    Object.entries(documents).filter(
      ([document, count]) => count[1] > 0 && (!filter.document || document === filter.document)
    )
  );
  const uptime: UptimeCount =
    !filter.uf && !filter.document
      ? report.uptime
      : [...byUf.values()].reduce<UptimeCount>((s, c) => [s[0] + c[0], s[1] + c[1]], [0, 0]);
  // Os dias do relatório valem para o Brasil inteiro, e não para um filtro.
  const whole = !filter.uf && !filter.document;
  return {
    uptime,
    byDocument,
    byUf,
    days: whole ? report.days : null,
    firstDay: report.firstDay,
    lastDay: report.lastDay,
  };
}

/**
 * "99,87%", ou "sem leitura" com total 0. Corta em vez de arredondar: uma leitura
 * fora do ar em 50 mil não pode virar "100%".
 */
export function percentText([up, total]: UptimeCount): string {
  if (total === 0) return 'sem leitura';
  const hundredths = Math.floor((up * 10_000) / total);
  return `${(hundredths / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

/** A porcentagem em número, com o mesmo corte; `null` sem leitura. */
export function percent([up, total]: UptimeCount): number | null {
  return total === 0 ? null : Math.floor((up * 10_000) / total) / 100;
}
