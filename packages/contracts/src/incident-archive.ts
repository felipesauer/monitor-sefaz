import { z } from 'zod';
import { isUp } from './availability.js';
import {
  serviceStateSchema,
  type HistoryFileDTO,
  type ServiceStateValue,
  type ServiceStatusDTO,
} from './schemas.js';

/**
 * Arquivo de ocorrências, acumulado pela coleta e publicado como
 * `incidents.json`. O histórico detalhado só guarda 72h no KV e 7 dias no
 * Pages; aqui fica cada trecho fora do ar ou instável de cada serviço, com
 * início e fim, por 90 dias. Quem lê junta os serviços do mesmo autorizador que
 * caíram juntos (um SVRS fora vira uma ocorrência só).
 */

/** Dias guardados depois do fim de um trecho. */
export const INCIDENT_ARCHIVE_RETENTION_DAYS = 90;

/** Um trecho seguido de leituras fora do ar ou instáveis de um serviço. */
export const incidentRunSchema = z.object({
  /** `{document}:{uf}`, como no status. */
  id: z.string(),
  authorizer: z.string(),
  /** Pior estado lido no trecho. */
  state: serviceStateSchema,
  /** Primeira leitura fora do normal (ISO 8601). */
  start: z.string(),
  /** Primeira leitura de volta ao ar; null enquanto não voltou. */
  end: z.string().nullable(),
});
export type IncidentRunDTO = z.infer<typeof incidentRunSchema>;

export const incidentArchiveSchema = z.object({
  v: z.literal(1),
  /** Desde quando o arquivo cobre (a primeira coleta incorporada, ou o histórico usado de semente). */
  since: z.string(),
  /** Instante da última coleta incorporada. */
  updatedAt: z.string(),
  runs: z.array(incidentRunSchema),
  /**
   * Os serviços que o monitor passou a ler depois de `since`, e desde quando. Sem
   * isto, um serviço novo parece nunca ter caído no período inteiro.
   */
  readSince: z.record(z.string(), z.string()).optional(),
});
export type IncidentArchiveDTO = z.infer<typeof incidentArchiveSchema>;

export { emptyIncidentArchive } from './incident-archive-empty.js';

/** Ordem de gravidade para guardar o pior estado do trecho. */
const SEVERITY: Record<ServiceStateValue, number> = {
  DOWN: 4,
  SLOWDOWN: 3,
  ERROR: 2,
  CONTINGENCY: 1,
  OPERATIONAL: 0,
};

/** Estados que abrem um trecho. "Sem dados" é falha da fonte, não da SEFAZ. */
export function countsAsIncident(state: ServiceStateValue): boolean {
  return !isUp(state) && state !== 'ERROR';
}

type RoundService = Pick<ServiceStatusDTO, 'id' | 'state' | 'authorizer'>;

/**
 * Soma uma rodada ao arquivo: abre um trecho para o serviço que saiu do ar,
 * guarda o pior estado de um trecho aberto e fecha o trecho do serviço que
 * voltou. "Sem dados" não abre nem fecha nada. Devolve um objeto novo.
 */
export function recordIncidentRound(
  archive: IncidentArchiveDTO,
  services: readonly RoundService[],
  generatedAt: string
): IncidentArchiveDTO {
  const runs = archive.runs.map((r) => ({ ...r }));
  const open = new Map<string, IncidentRunDTO>();
  for (const r of runs) if (r.end === null) open.set(r.id, r);

  for (const s of services) {
    const current = open.get(s.id);
    if (countsAsIncident(s.state)) {
      if (!current) {
        const run: IncidentRunDTO = {
          id: s.id,
          authorizer: s.authorizer,
          state: s.state,
          start: generatedAt,
          end: null,
        };
        runs.push(run);
        open.set(s.id, run);
      } else if (SEVERITY[s.state] > SEVERITY[current.state]) {
        current.state = s.state;
      }
    } else if (current && isUp(s.state)) {
      current.end = generatedAt;
      open.delete(s.id);
    }
  }

  const empty = archive.runs.length === 0 && Date.parse(archive.since) === 0;
  return {
    v: 1,
    since: empty ? generatedAt : archive.since,
    updatedAt: generatedAt,
    runs,
  };
}

/**
 * Começa o arquivo a partir do history.json (7 dias), para ele não nascer
 * vazio. Só roda com o arquivo vazio: um trecho já gravado pela coleta nunca é
 * reescrito. Os dias mais antigos do history.json têm um ponto por hora, então
 * o início e o fim desses trechos têm a precisão de uma hora.
 */
export function seedIncidentsFromHistory(
  archive: IncidentArchiveDTO,
  history: HistoryFileDTO,
  authorizerOf: (id: string) => string | undefined
): IncidentArchiveDTO {
  if (archive.runs.length > 0 || Date.parse(archive.since) !== 0) return archive;
  const runs: IncidentRunDTO[] = [];
  let since = Number.POSITIVE_INFINITY;
  for (const [id, points] of Object.entries(history.series)) {
    const authorizer = authorizerOf(id);
    if (!authorizer) continue;
    const sorted = points
      .map((p) => ({ t: Date.parse(p.timestamp), state: p.state }))
      .filter((p) => !Number.isNaN(p.t))
      .sort((a, b) => a.t - b.t);
    if (sorted[0]) since = Math.min(since, sorted[0].t);
    let open: IncidentRunDTO | null = null;
    for (const p of sorted) {
      if (countsAsIncident(p.state)) {
        if (!open) {
          open = { id, authorizer, state: p.state, start: new Date(p.t).toISOString(), end: null };
        } else if (SEVERITY[p.state] > SEVERITY[open.state]) {
          open.state = p.state;
        }
      } else if (open && isUp(p.state)) {
        open.end = new Date(p.t).toISOString();
        runs.push(open);
        open = null;
      }
    }
    if (open) runs.push(open);
  }
  if (!Number.isFinite(since)) return archive;
  runs.sort((a, b) => a.start.localeCompare(b.start));
  return { ...archive, since: new Date(since).toISOString(), runs };
}

/** Tira os trechos que terminaram há mais de `keepDays`; os abertos ficam. */
export function pruneIncidentArchive(
  archive: IncidentArchiveDTO,
  now: string,
  keepDays: number = INCIDENT_ARCHIVE_RETENTION_DAYS
): IncidentArchiveDTO {
  const cutoff = Date.parse(now) - keepDays * 86_400_000;
  const runs = archive.runs.filter((r) => r.end === null || Date.parse(r.end) >= cutoff);
  const since = Date.parse(archive.since) < cutoff ? new Date(cutoff).toISOString() : archive.since;
  return { ...archive, since, runs };
}
