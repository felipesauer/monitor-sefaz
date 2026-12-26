import { paint, staleNote, updatedAt } from './format.js';
import { STATE_LABEL, UFS, docLabel, fetchSiteText, isStale } from './status.js';

export const INCIDENT_DEFAULT_DAYS = 7;
export const INCIDENT_MAX_DAYS = 90;
const DAY_MS = 86_400_000;

type IncidentState = 'DOWN' | 'SLOWDOWN';

interface IncidentRun {
  document: string;
  uf: string;
  authorizer: string;
  state: IncidentState;
  start: string;
  end: string | null;
  /** A queda deixou de ser lida: ninguém viu a volta, mesmo se o trecho foi encerrado. */
  lastReadAt?: string;
}

interface LateReading {
  document: string;
  uf: string;
  since: string;
}

interface IncidentArchive {
  since: string;
  updatedAt: string;
  runs: IncidentRun[];
  readSince: LateReading[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Datas do arquivo são instantes ISO, não datas locais do terminal. */
function instant(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function serviceOf(id: unknown): { document: string; uf: string } | null {
  if (typeof id !== 'string') return null;
  const [document, uf, ...rest] = id.split(':');
  if (
    !document ||
    !/^[A-Za-z0-9]+$/.test(document) ||
    !uf ||
    rest.length ||
    !UFS.some((u) => u === uf)
  )
    return null;
  return { document, uf };
}

function invalidArchive(): never {
  // Descartar uma ocorrência inválida e mostrar "nenhuma" poderia esconder uma queda.
  throw new Error('o incidents.json veio num formato inesperado');
}

function parseRun(raw: unknown, lastUpdate: number): IncidentRun {
  if (!isRecord(raw)) return invalidArchive();
  const service = serviceOf(raw.id);
  const { authorizer, state, start, end, lastReadAt } = raw;
  if (
    !service ||
    typeof authorizer !== 'string' ||
    (state !== 'DOWN' && state !== 'SLOWDOWN') ||
    !instant(start) ||
    (end !== null && !instant(end)) ||
    (lastReadAt !== undefined && !instant(lastReadAt))
  ) {
    return invalidArchive();
  }
  const from = Date.parse(start);
  const until = end === null ? lastUpdate : Date.parse(end);
  if (
    from > until ||
    until > lastUpdate ||
    (lastReadAt !== undefined &&
      (Date.parse(lastReadAt) < from ||
        Date.parse(lastReadAt) > until ||
        (end !== null && Date.parse(lastReadAt) !== until)))
  ) {
    return invalidArchive();
  }
  return { ...service, authorizer, state, start, end, lastReadAt };
}

/** Lê o mesmo arquivo publicado pelo coletor. Não depende da leitura de status atual. */
export async function fetchIncidents(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<IncidentArchive> {
  let raw: unknown;
  const text = await fetchSiteText(siteUrl, 'data/incidents.json', fetchImpl);
  try {
    raw = JSON.parse(text);
  } catch {
    return invalidArchive();
  }
  if (
    !isRecord(raw) ||
    (raw.v !== undefined && raw.v !== 1) ||
    !instant(raw.since) ||
    !instant(raw.updatedAt) ||
    Date.parse(raw.since) > Date.parse(raw.updatedAt) ||
    !Array.isArray(raw.runs) ||
    (raw.readSince !== undefined && !isRecord(raw.readSince))
  ) {
    return invalidArchive();
  }
  const lastUpdate = Date.parse(raw.updatedAt);
  const runs = raw.runs.map((run: unknown) => parseRun(run, lastUpdate));
  const readSince = Object.entries(raw.readSince ?? {}).map(([id, since]) => {
    const service = serviceOf(id);
    if (!service || !instant(since) || Date.parse(since) > lastUpdate) return invalidArchive();
    return { ...service, since };
  });
  return { since: raw.since, updatedAt: raw.updatedAt, runs, readSince };
}

type IncidentStatus = 'closed' | 'ongoing' | 'unread' | 'unconfirmed';

interface IncidentRow extends Omit<IncidentRun, 'lastReadAt'> {
  status: IncidentStatus;
  /** O trecho ainda está aberto no arquivo; não prova que o serviço continua fora do ar. */
  open: boolean;
  /** Última hora conhecida do trecho. A duração nunca passa dela. */
  observedUntil: string;
  durationMs: number;
}

export interface IncidentsView {
  since: string;
  updatedAt: string;
  stale: boolean;
  days: number;
  ufs: readonly string[];
  documents: readonly string[];
  requestedFrom: string;
  /** Primeiro instante coberto no período pedido; null quando não há sobreposição. */
  coveredFrom: string | null;
  /** O período não está todo coberto, ou a atualidade do arquivo é incerta. */
  incomplete: boolean;
  lateReadings: LateReading[];
  incidents: IncidentRow[];
  warnings: string[];
}

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

function brasilia(iso: string): string {
  return dateTime.format(Date.parse(iso));
}

function durationText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const h = hours % 24;
  const dayText = days === 1 ? '1 dia' : `${days} dias`;
  return h ? `${dayText} e ${h} h` : dayText;
}

function incidentRow(run: IncidentRun, archive: IncidentArchive, uncertain: boolean): IncidentRow {
  const { lastReadAt, end, ...service } = run;
  // lastReadAt tem prioridade: o end do arquivo pode ser só o fechamento por falta de leitura.
  const observedUntil = lastReadAt ?? end ?? archive.updatedAt;
  const status: IncidentStatus =
    lastReadAt !== undefined
      ? 'unread'
      : end !== null
        ? 'closed'
        : uncertain
          ? 'unconfirmed'
          : 'ongoing';
  return {
    ...service,
    end: status === 'closed' ? end : null,
    status,
    open: end === null,
    observedUntil,
    durationMs: Date.parse(observedUntil) - Date.parse(run.start),
  };
}

/** Filtra pela UF de cada trecho (não a do conjunto) e pelo período em que ele estava aberto. */
export function incidentsView(
  archive: IncidentArchive,
  ufs: readonly string[],
  documents: readonly string[],
  days: number,
  now: number
): IncidentsView {
  const from = now - days * DAY_MS;
  const at = Date.parse(archive.updatedAt);
  const coverage = Math.max(from, Date.parse(archive.since));
  const coveredFrom = coverage <= Math.min(at, now) ? new Date(coverage).toISOString() : null;
  const stale = isStale(archive.updatedAt, now);
  const future = at > now;
  const inScope = ({ uf, document }: { uf: string; document: string }) =>
    (!ufs.length || ufs.includes(uf)) && (!documents.length || documents.includes(document));
  const lateReadings = archive.readSince.filter(
    (reading) => inScope(reading) && Date.parse(reading.since) > coverage
  );
  const incidents = archive.runs
    .filter(
      (run) =>
        inScope(run) &&
        Date.parse(run.start) <= now &&
        (run.end === null || Date.parse(run.end) >= from)
    )
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
    .map((run) => incidentRow(run, archive, stale || future));
  const warnings: string[] = [];
  const note = staleNote(archive.updatedAt, now);
  if (note) warnings.push(note);
  if (future) {
    warnings.push('Atenção: o arquivo tem data da leitura no futuro; confira o relógio.');
  }
  if (!coveredFrom) {
    warnings.push('Atenção: o arquivo não cobre o período pedido.');
  } else if (coverage > from) {
    warnings.push(`Atenção: o arquivo só cobre desde ${brasilia(coveredFrom)} (Brasília).`);
  }
  if (lateReadings.length) {
    const list = lateReadings
      .map((r) => `${docLabel(r.document)} em ${r.uf} desde ${brasilia(r.since)}`)
      .join('; ');
    warnings.push(`Atenção: serviços lidos há menos tempo (Brasília): ${list}.`);
  }
  return {
    since: archive.since,
    updatedAt: archive.updatedAt,
    stale,
    days,
    ufs,
    documents,
    requestedFrom: new Date(from).toISOString(),
    coveredFrom,
    incomplete: stale || future || !coveredFrom || coverage > from || lateReadings.length > 0,
    lateReadings,
    incidents,
    warnings,
  };
}

export function formatIncidents(view: IncidentsView, color: boolean): string {
  const ufs = view.ufs.length ? view.ufs.join(', ') : 'todas as UFs';
  const docs = view.documents.length
    ? view.documents.map(docLabel).join(', ')
    : 'todos os documentos';
  const period = view.days === 1 ? 'último dia' : `últimos ${view.days} dias`;
  const lines = [
    `Ocorrências da SEFAZ (${ufs}; ${docs}) · ${updatedAt(view.updatedAt)}`,
    `Período pedido: ${period}. Horários de Brasília.`,
    ...view.warnings,
  ];
  if (!view.incidents.length) {
    if (!view.coveredFrom) {
      lines.push('Não dá para dizer se houve queda: o arquivo não tem leitura nesse período.');
    } else if (view.incomplete) {
      lines.push(
        'Nada registrado no trecho coberto; não dá para afirmar que não houve queda no período inteiro.'
      );
    } else {
      lines.push('Nenhuma queda ou instabilidade registrada no período.');
    }
  }
  for (const incident of view.incidents) {
    const what = `${docLabel(incident.document)} em ${incident.uf} · ${paint(STATE_LABEL[incident.state], incident.state, { color })}`;
    const start = brasilia(incident.start);
    const until = brasilia(incident.observedUntil);
    const duration = durationText(incident.durationMs);
    const finish =
      incident.status === 'closed'
        ? `fim: ${until} (${duration})`
        : incident.status === 'unread'
          ? `sem leitura desde ${until} (${duration} até ali; volta não confirmada)`
          : incident.status === 'unconfirmed'
            ? `sem fim registrado até a última leitura, ${until} (${duration} até ali)`
            : `em andamento na última leitura, ${until} (${duration} até ali)`;
    lines.push(`  ${what} · início: ${start}; ${finish}`);
  }
  return lines.join('\n');
}
