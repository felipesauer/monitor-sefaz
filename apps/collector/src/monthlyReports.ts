import { existsSync, readFileSync } from 'node:fs';
import {
  countsAsIncident,
  monthlyReportsFileSchema,
  uptimeDay,
  type IncidentArchiveDTO,
  type MonthlyReportDTO,
  type MonthlyReportIncidentDTO,
  type MonthlyReportsFileDTO,
  type ServiceStateValue,
  type UptimeCountDTO,
  type UptimeDailyDTO,
} from '@monitor-sefaz/contracts';

/**
 * Relatórios mensais: no primeiro dia de cada mês, a coleta grava o retrato do
 * mês que fechou em `monthly-reports.json`, a partir dos contadores por dia
 * (`uptime-daily.json`) e do arquivo de ocorrências (`incidents.json`). Um mês
 * gravado não muda mais: a página dele é fixa.
 */

/** Ocorrências mais longas guardadas por mês. */
export const LONGEST_INCIDENTS = 10;
/** Dois trechos do mesmo autorizador separados por menos que isso são a mesma ocorrência. */
const MERGE_MS = 15 * 60 * 1000;

const SEVERITY: Record<ServiceStateValue, number> = {
  DOWN: 4,
  SLOWDOWN: 3,
  ERROR: 2,
  CONTINGENCY: 1,
  OPERATIONAL: 0,
};

export function emptyMonthlyReports(): MonthlyReportsFileDTO {
  return { v: 1, months: [] };
}

/** Lê o arquivo da coleta anterior; ausente ou ilegível, começa vazio. */
export function loadMonthlyReports(path: string): MonthlyReportsFileDTO {
  if (!existsSync(path)) return emptyMonthlyReports();
  try {
    return monthlyReportsFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyMonthlyReports();
  }
}

interface Run {
  document: string;
  authorizer: string;
  ufs: string[];
  state: ServiceStateValue;
  start: number;
  end: number | null;
}

/**
 * As ocorrências que começaram em `month`, juntando os serviços do mesmo
 * autorizador e documento que caíram juntos (um SVRS fora vira uma ocorrência
 * com várias UFs), como faz a aba Ocorrências do site.
 */
export function monthIncidents(archive: IncidentArchiveDTO, month: string): Run[] {
  const runs: Run[] = [];
  for (const r of archive.runs) {
    if (!countsAsIncident(r.state)) continue;
    const start = Date.parse(r.start);
    if (Number.isNaN(start) || uptimeDay(start).slice(0, 7) !== month) continue;
    const end = r.end === null ? null : Date.parse(r.end);
    const [document, uf] = r.id.split(':') as [string, string];
    runs.push({
      document,
      authorizer: r.authorizer,
      ufs: [uf],
      state: r.state,
      start,
      end: end === null || Number.isNaN(end) ? null : end,
    });
  }
  runs.sort((a, b) => a.start - b.start);
  const merged: Run[] = [];
  for (const run of runs) {
    const same = merged.find(
      (m) =>
        m.document === run.document &&
        m.authorizer === run.authorizer &&
        run.start <= (m.end ?? Number.POSITIVE_INFINITY) + MERGE_MS
    );
    if (!same) {
      merged.push({ ...run, ufs: [...run.ufs] });
      continue;
    }
    for (const uf of run.ufs) if (!same.ufs.includes(uf)) same.ufs.push(uf);
    if (SEVERITY[run.state] > SEVERITY[same.state]) same.state = run.state;
    same.end = same.end === null || run.end === null ? null : Math.max(same.end, run.end);
  }
  for (const m of merged) m.ufs.sort();
  return merged;
}

const add = (acc: Map<string, UptimeCountDTO>, key: string, up: number, total: number) => {
  const prev = acc.get(key) ?? [0, 0];
  acc.set(key, [prev[0] + up, prev[1] + total]);
};

const ratio = ([up, total]: UptimeCountDTO) => (total > 0 ? up / total : 0);

/**
 * O retrato de `month` (`AAAA-MM`), ou `null` quando o mês não tem leitura.
 * `monthEnd` é o fim do mês, para medir as ocorrências que ainda não tinham
 * voltado quando ele fechou.
 */
export function buildMonthlyReport(
  daily: UptimeDailyDTO,
  archive: IncidentArchiveDTO,
  month: string,
  generatedAt: string
): MonthlyReportDTO | null {
  const days = Object.keys(daily.days)
    .filter((day) => day.startsWith(`${month}-`))
    .sort();
  const overall: UptimeCountDTO = [0, 0];
  const byDocument = new Map<string, UptimeCountDTO>();
  const byUf = new Map<string, UptimeCountDTO>();
  const byUfDocument = new Map<string, Map<string, UptimeCountDTO>>();
  const daysWithData: string[] = [];
  for (const day of days) {
    let any = false;
    for (const [id, [up, total]] of Object.entries(daily.days[day]!)) {
      if (total <= 0) continue;
      const [document, uf] = id.split(':') as [string, string];
      if (!document || !uf) continue;
      any = true;
      overall[0] += up;
      overall[1] += total;
      add(byDocument, document, up, total);
      add(byUf, uf, up, total);
      const docs = byUfDocument.get(uf) ?? new Map<string, UptimeCountDTO>();
      add(docs, document, up, total);
      byUfDocument.set(uf, docs);
    }
    if (any) daysWithData.push(day);
  }
  if (overall[1] === 0) return null;

  const incidents = monthIncidents(archive, month);
  const perUf = new Map<string, number>();
  for (const incident of incidents) {
    for (const uf of incident.ufs) perUf.set(uf, (perUf.get(uf) ?? 0) + 1);
  }
  const monthStart = Date.parse(`${month}-01T03:00:00Z`);
  const [year, m] = month.split('-').map(Number) as [number, number];
  const monthEnd = Date.UTC(m === 12 ? year + 1 : year, m === 12 ? 0 : m, 1, 3);
  const duration = (r: Run) => (r.end ?? monthEnd) - r.start;
  const longest: MonthlyReportIncidentDTO[] = [...incidents]
    .sort((a, b) => duration(b) - duration(a) || a.start - b.start)
    .slice(0, LONGEST_INCIDENTS)
    .map((r) => ({
      document: r.document,
      authorizer: r.authorizer,
      ufs: r.ufs,
      state: r.state,
      start: new Date(r.start).toISOString(),
      end: r.end === null ? null : new Date(r.end).toISOString(),
    }));
  const archiveSince = Date.parse(archive.since);

  const ufs = [...byUf.entries()]
    .map(([uf, uptime]) => ({
      uf,
      uptime,
      documents: Object.fromEntries(
        [...(byUfDocument.get(uf) ?? new Map<string, UptimeCountDTO>()).entries()].sort(
          ([a], [b]) => a.localeCompare(b)
        )
      ),
      incidents: perUf.get(uf) ?? 0,
    }))
    .sort((a, b) => ratio(b.uptime) - ratio(a.uptime) || a.uf.localeCompare(b.uf));

  return {
    month,
    generatedAt,
    firstDay: daysWithData[0]!,
    lastDay: daysWithData.at(-1)!,
    days: daysWithData.length,
    uptime: overall,
    documents: Object.fromEntries([...byDocument.entries()].sort(([a], [b]) => a.localeCompare(b))),
    ufs,
    incidentCount: incidents.length,
    longestIncidents: longest,
    incidentsSince:
      Number.isFinite(archiveSince) && archiveSince > monthStart ? archive.since : null,
  };
}

/**
 * Grava os meses fechados que ainda não têm relatório. Fechado é todo mês
 * anterior ao de `generatedAt` (horário de Brasília). Um mês já gravado não é
 * recalculado, nem quando os dados mudam depois.
 */
export function updateMonthlyReports(
  previous: MonthlyReportsFileDTO,
  daily: UptimeDailyDTO,
  archive: IncidentArchiveDTO,
  generatedAt: string
): { file: MonthlyReportsFileDTO; added: string[] } {
  const current = uptimeDay(generatedAt).slice(0, 7);
  const done = new Set(previous.months.map((r) => r.month));
  const candidates = [...new Set(Object.keys(daily.days).map((day) => day.slice(0, 7)))]
    .filter((month) => month < current && !done.has(month))
    .sort();
  const added: MonthlyReportDTO[] = [];
  for (const month of candidates) {
    const report = buildMonthlyReport(daily, archive, month, generatedAt);
    if (report) added.push(report);
  }
  if (added.length === 0) return { file: previous, added: [] };
  const months = [...previous.months, ...added].sort((a, b) => a.month.localeCompare(b.month));
  return { file: { v: 1, months }, added: added.map((r) => r.month) };
}
