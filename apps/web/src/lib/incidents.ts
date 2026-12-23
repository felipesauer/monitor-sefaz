import type { IncidentArchiveDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import { isUp, uptimeDay, type ExpandedHistoryPoint } from '@monitor-sefaz/contracts/lite';
import { STATE_SEVERITY } from '../components/serviceState.js';
import { isFailing } from './summary.js';

/** Uma ocorrência: um trecho fora do ar ou instável, de um autorizador num documento. */
export interface Incident {
  document: string;
  authorizer: string;
  ufs: string[];
  /** Pior estado lido no trecho. */
  state: ServiceStateValue;
  start: number;
  /** Primeira leitura de volta ao normal; null se ainda não voltou. */
  end: number | null;
  /**
   * Só na que terminou por falta de leitura: a última leitura, que é também o `end`. Ninguém
   * viu o serviço voltar.
   */
  lastReadAt?: number;
  /**
   * Numa lista de um estado só, o início da ocorrência que o junta aos outros do mesmo
   * autorizador, quando não é o dele: é por esse início que o registro é encontrado.
   */
  recordStart?: number;
}

/** Intervalo dentro do qual dois trechos do mesmo autorizador são a mesma ocorrência. */
export const MERGE_MS = 15 * 60 * 1000;

/**
 * Deriva as ocorrências do histórico: cada trecho seguido de leituras fora do
 * ar ou instáveis, de cada serviço, e depois junta os serviços do mesmo
 * autorizador e documento que caíram juntos (um SVRS fora vira uma ocorrência
 * com 16 UFs, não 16). Mais recentes primeiro.
 *
 * Numa série de um ponto por hora, a queda que coube entre dois pontos só aparece no
 * `worstState`: ela sai com a hora inteira, que é a precisão que a série tem.
 */
export function deriveIncidents(
  series: Record<string, readonly ExpandedHistoryPoint[]>,
  authorizerOf: (id: string) => string | undefined,
  since: number
): Incident[] {
  const runs: Incident[] = [];
  for (const [id, points] of Object.entries(series)) {
    const [document, uf] = id.split(':') as [string, string];
    const authorizer = authorizerOf(id) ?? uf;
    const sorted = [...points]
      .map((p) => ({
        t: Date.parse(p.timestamp),
        state: p.state,
        worst: p.worstState ?? p.state,
      }))
      .filter((p) => !Number.isNaN(p.t) && p.t >= since)
      .sort((a, b) => a.t - b.t);
    let open: Incident | null = null;
    for (const [i, p] of sorted.entries()) {
      if (isFailing(p.state)) {
        if (!open)
          open = { document, authorizer, ufs: [uf], state: p.worst, start: p.t, end: null };
        else if (STATE_SEVERITY[p.worst] > STATE_SEVERITY[open.state]) open.state = p.worst;
        continue;
      }
      if (open && isUp(p.state)) {
        open.end = p.t;
        runs.push(open);
        open = null;
      }
      const next = sorted[i + 1];
      if (!open && isFailing(p.worst) && next && !isFailing(next.state)) {
        runs.push({ document, authorizer, ufs: [uf], state: p.worst, start: p.t, end: next.t });
      }
    }
    if (open) runs.push(open);
  }

  return mergeIncidentRuns(runs);
}

/**
 * Junta os trechos do mesmo autorizador e documento que se sobrepõem (um SVRS
 * fora vira uma ocorrência com 16 UFs, não 16). Mais recentes primeiro.
 */
export function mergeIncidentRuns(runs: readonly Incident[]): Incident[] {
  const sortedRuns = [...runs].sort((a, b) => a.start - b.start);
  const merged: Incident[] = [];
  for (const run of sortedRuns) {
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
    if (STATE_SEVERITY[run.state] > STATE_SEVERITY[same.state]) same.state = run.state;
    joinEnd(same, run);
  }
  for (const m of merged) m.ufs.sort();
  return merged.sort((a, b) => (b.end ?? Infinity) - (a.end ?? Infinity) || b.start - a.start);
}

/**
 * O fim da ocorrência com mais um trecho: vale o do que terminou por último. No empate, uma
 * volta lida vale mais que a falta de leitura.
 */
function joinEnd(incident: Incident, run: Incident): void {
  if (incident.end === null) return;
  if (run.end !== null) {
    if (run.end < incident.end) return;
    if (run.end === incident.end && run.lastReadAt !== undefined) return;
  }
  incident.end = run.end;
  delete incident.lastReadAt;
  if (run.lastReadAt !== undefined) incident.lastReadAt = run.lastReadAt;
}

/**
 * Ocorrências do arquivo de 90 dias (incidents.json), juntadas por autorizador
 * como as do histórico. `since` corta as que terminaram antes dele.
 *
 * Com `uf`, só os trechos dela: os estados do SVRS caem e voltam em horas diferentes, e o
 * início, o fim e a gravidade do conjunto não valem para um deles.
 */
export function incidentsFromArchive(
  archive: IncidentArchiveDTO,
  since = 0,
  uf?: string
): Incident[] {
  const runs = archiveRuns(archive, since);
  const merged = mergeIncidentRuns(runs);
  if (!uf) return merged;
  return mergeIncidentRuns(runs.filter((r) => r.ufs[0] === uf)).map((own) => {
    const whole = merged.find(
      (m) =>
        m.document === own.document &&
        m.authorizer === own.authorizer &&
        m.start <= own.start &&
        own.start <= (m.end ?? Number.POSITIVE_INFINITY)
    );
    return whole && whole.start !== own.start ? { ...own, recordStart: whole.start } : own;
  });
}

/** Os trechos do arquivo, um por serviço, sem os que têm data ilegível. */
function archiveRuns(archive: IncidentArchiveDTO, since: number): Incident[] {
  const runs: Incident[] = [];
  for (const r of archive.runs) {
    const [document, uf] = r.id.split(':') as [string, string];
    const start = Date.parse(r.start);
    const end = r.end === null ? null : Date.parse(r.end);
    if (Number.isNaN(start) || (end !== null && (Number.isNaN(end) || end < since))) continue;
    runs.push({
      document,
      authorizer: r.authorizer,
      ufs: [uf],
      state: r.state,
      start,
      end,
      // No trecho aberto, é só a leitura que faltou: ele ainda pode voltar.
      ...(end !== null && r.lastReadAt !== undefined ? { lastReadAt: end } : {}),
    });
  }
  return runs;
}

/** Quedas de uma UF num mês: quantas e quanto tempo levaram, em média, para voltar. */
export interface UfIncidentStats {
  readonly count: number;
  /** Média de duração das que já voltaram, em ms; null se nenhuma voltou. */
  readonly meanRecoveryMs: number | null;
}

/**
 * Por UF, as ocorrências que começaram no mês (`AAAA-MM`, horário de
 * Brasília): uma queda do SVRS conta uma vez para cada UF que ele atende, com a duração
 * que teve nela.
 * Só entram documentos de `documents`.
 */
export function incidentStatsByUf(
  archive: IncidentArchiveDTO,
  month: string,
  documents: readonly string[]
): Map<string, UfIncidentStats> {
  const acc = new Map<string, { count: number; closed: number; total: number }>();
  const byUf = new Map<string, Incident[]>();
  for (const run of archiveRuns(archive, 0)) {
    const uf = run.ufs[0]!;
    byUf.set(uf, [...(byUf.get(uf) ?? []), run]);
  }
  for (const [uf, runs] of byUf) {
    for (const incident of mergeIncidentRuns(runs)) {
      if (!documents.includes(incident.document)) continue;
      if (uptimeDay(incident.start).slice(0, 7) !== month) continue;
      const a = acc.get(uf) ?? { count: 0, closed: 0, total: 0 };
      a.count += 1;
      if (incident.end !== null) {
        a.closed += 1;
        a.total += incident.end - incident.start;
      }
      acc.set(uf, a);
    }
  }
  return new Map(
    [...acc.entries()].map(([uf, a]) => [
      uf,
      { count: a.count, meanRecoveryMs: a.closed ? a.total / a.closed : null },
    ])
  );
}
