import type { IncidentArchiveDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { recordIncidentRound, uptimeDay } from '@monitor-sefaz/contracts/lite';
import type { Incident } from './incidents.js';
import { TIME_ZONE, dayKey, formatDate, isStale } from './time.js';

export interface IncidentFilter {
  document?: string;
  /** Só as que ainda estavam abertas depois deste instante (ms). */
  since: number;
}

/**
 * Ocorrências que tocam a janela e batem com os filtros. O estado não é um filtro daqui:
 * a lista de um estado só vem pronta de `incidentsFromArchive`, com os horários dele.
 */
export function filterIncidents(
  incidents: readonly Incident[],
  filter: IncidentFilter
): Incident[] {
  return incidents.filter(
    (i) =>
      (i.end ?? Number.POSITIVE_INFINITY) >= filter.since &&
      (!filter.document || i.document === filter.document)
  );
}

export interface IncidentSummary {
  count: number;
  ongoing: number;
  /** Média das que voltaram, em ms; null se nenhuma voltou. */
  meanRecoveryMs: number | null;
  longestMs: number | null;
}

export function summarizeIncidents(incidents: readonly Incident[], now: number): IncidentSummary {
  const closed = incidents.filter((i) => i.end !== null);
  const spans = incidents.map((i) => (i.end ?? now) - i.start);
  return {
    count: incidents.length,
    ongoing: incidents.length - closed.length,
    meanRecoveryMs: closed.length
      ? closed.reduce((sum, i) => sum + (i.end! - i.start), 0) / closed.length
      : null,
    longestMs: spans.length ? Math.max(...spans) : null,
  };
}

/** Metade das ocorrências que voltaram voltou em até este tempo (ms); null se nenhuma voltou. */
export function medianRecoveryMs(incidents: readonly Incident[]): number | null {
  const spans = incidents
    .filter((i) => i.end !== null)
    .map((i) => i.end! - i.start)
    .sort((a, b) => a - b);
  if (spans.length === 0) return null;
  const mid = Math.floor(spans.length / 2);
  return spans.length % 2 === 0 ? (spans[mid - 1]! + spans[mid]!) / 2 : spans[mid]!;
}

/** A ocorrência mais longa (a em andamento conta até `now`); null sem nenhuma. */
export function longestIncident(incidents: readonly Incident[], now: number): Incident | null {
  let best: Incident | null = null;
  let bestMs = -1;
  for (const i of incidents) {
    const ms = (i.end ?? now) - i.start;
    if (ms > bestMs) {
      best = i;
      bestMs = ms;
    }
  }
  return best;
}

/**
 * Quantas ocorrências começaram nos `days` dias anteriores à janela atual, com
 * os mesmos filtros. `null` quando o arquivo ainda não cobre esse período
 * inteiro (a comparação sairia errada).
 */
export function previousPeriodCount(
  incidents: readonly Incident[],
  filter: Omit<IncidentFilter, 'since'>,
  now: number,
  days: number,
  archiveSince: number
): number | null {
  const to = now - days * 86_400_000;
  const from = to - days * 86_400_000;
  if (!(archiveSince > 0) || archiveSince > from) return null;
  return incidents.filter(
    (i) => i.start >= from && i.start < to && (!filter.document || i.document === filter.document)
  ).length;
}

/** Quantas ocorrências começaram num dia, por tipo. */
export interface IncidentDay {
  /** "2026-12-15", no horário de Brasília. */
  key: string;
  /** "15/12". */
  label: string;
  down: number;
  slow: number;
}

/**
 * As ocorrências contadas no dia em que começaram, nos últimos `days` dias até
 * `now` (o mais antigo primeiro). Uma que começou antes da janela conta no
 * primeiro dia dela, que é quando ela aparece na lista.
 */
export function incidentsPerDay(
  incidents: readonly Incident[],
  now: number,
  days: number
): IncidentDay[] {
  const out: IncidentDay[] = [];
  const index = new Map<string, IncidentDay>();
  for (let k = days - 1; k >= 0; k--) {
    const ms = now - k * 86_400_000;
    const key = dayKey(ms);
    if (index.has(key)) continue;
    const day = { key, label: `${key.slice(8, 10)}/${key.slice(5, 7)}`, down: 0, slow: 0 };
    index.set(key, day);
    out.push(day);
  }
  const first = out[0];
  for (const incident of incidents) {
    const day = index.get(dayKey(incident.start)) ?? (incident.start < now ? first : undefined);
    if (!day) continue;
    if (incident.state === 'DOWN') day.down++;
    else day.slow++;
  }
  return out;
}

/**
 * O arquivo, se a coleta já gravou algum. Sem ele (404) a leitura devolve um vazio
 * com data zero: contar "0 ocorrências" ali seria afirmar o que ninguém mediu.
 */
export function recordedArchive(
  archive: IncidentArchiveDTO | undefined
): IncidentArchiveDTO | undefined {
  return archive && Date.parse(archive.since) > 0 ? archive : undefined;
}

/** Quantos dias o arquivo de ocorrências guarda. */
export const ARCHIVE_DAYS = 90;

/** O arquivo ainda não chegou aos 90 dias: o `since` dele é quando o registro começou. */
const startedWithinWindow = (archive: IncidentArchiveDTO): boolean =>
  Date.parse(archive.since) > Date.parse(archive.updatedAt) - ARCHIVE_DAYS * 86_400_000;

/**
 * O período que o arquivo cobre, para completar uma frase: "em 90 dias" ou, enquanto
 * ele for mais novo que isso, "desde 14/12". Sem o arquivo, vale o período pedido.
 */
export function incidentPeriod(archive: IncidentArchiveDTO | undefined): string {
  const recorded = recordedArchive(archive);
  return recorded && startedWithinWindow(recorded)
    ? `desde ${formatDate(Date.parse(recorded.since))}`
    : `em ${ARCHIVE_DAYS} dias`;
}

/**
 * Dá para contar as quedas do mês (`AAAA-MM`, horário de Brasília)? Só enquanto ele
 * estiver inteiro no arquivo: depois, as quedas dos primeiros dias já saíram. O mês em
 * que o registro começou é a exceção, e conta desde o começo do registro.
 */
export function archiveCoversMonth(
  archive: IncidentArchiveDTO | undefined,
  month: string
): boolean {
  const recorded = recordedArchive(archive);
  if (!recorded) return false;
  const since = Date.parse(recorded.since);
  return (
    since <= Date.parse(`${month}-01T00:00:00-03:00`) ||
    (startedWithinWindow(recorded) && uptimeDay(since).slice(0, 7) === month)
  );
}

/**
 * O arquivo de ocorrências já com a leitura do status ao vivo mais nova somada,
 * quando o arquivo existe e não está parado. Sem arquivo, ou com ele parado há
 * mais de meia hora, devolve o que havia (`undefined` se não havia nada).
 */
export function archiveWithLiveStatus(
  archive: IncidentArchiveDTO | undefined,
  status: StatusSnapshotDTO | undefined
): IncidentArchiveDTO | undefined {
  const recorded = recordedArchive(archive);
  if (!recorded) return undefined;
  if (!status) return recorded;
  const updatedAt = Date.parse(recorded.updatedAt);
  const statusAt = Date.parse(status.generatedAt);
  if (!(statusAt > updatedAt) || isStale(updatedAt, statusAt)) return recorded;
  return recordIncidentRound(recorded, status.services, status.generatedAt);
}

/** A UF que mais aparece nas ocorrências, com quantas; null sem ocorrência. */
export function mostAffectedUf(
  incidents: readonly Incident[]
): { uf: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const incident of incidents) {
    for (const uf of incident.ufs) counts.set(uf, (counts.get(uf) ?? 0) + 1);
  }
  let best: { uf: string; count: number } | null = null;
  for (const [uf, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!best || count > best.count) best = { uf, count };
  }
  return best;
}

const csvCell = (v: string | number): string => {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const isoBrasilia = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
});

/**
 * As ocorrências em CSV (separado por ponto e vírgula, como o Excel em
 * português espera), horários de Brasília. Uma em andamento sai sem fim.
 */
export function incidentsCsv(incidents: readonly Incident[], now: number): string {
  const head = ['inicio', 'fim', 'duracao_min', 'documento', 'autorizador', 'estado', 'ufs'];
  const rows = incidents.map((i) => [
    isoBrasilia.format(i.start),
    i.end === null ? '' : isoBrasilia.format(i.end),
    Math.round(((i.end ?? now) - i.start) / 60_000),
    i.document,
    i.authorizer,
    i.state === 'DOWN' ? 'fora do ar' : 'instável',
    i.ufs.join(' '),
  ]);
  // Sem a marca (BOM) no começo, o Excel lê o arquivo como ANSI e troca os acentos.
  return '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\n') + '\n';
}
