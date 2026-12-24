import { isUp } from './availability.js';
import type { IncidentArchiveDTO, IncidentRunDTO } from './incident-archive.js';
import type { ServiceStateValue, ServiceStatusDTO } from './schemas.js';

/**
 * A parte do arquivo de ocorrências que não depende do Zod: somar uma rodada. A home a
 * importa pela entrada `lite`, para pôr no arquivo publicado a leitura ao vivo que ele
 * ainda não tem; `incident-archive.ts` reexporta tudo.
 */

/** Ordem de gravidade para guardar o pior estado do trecho. */
export const SEVERITY: Record<ServiceStateValue, number> = {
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

/**
 * Quanto tempo um trecho fica aberto sem leitura do serviço. Uma leitura perdida não quer
 * dizer nada, mas sem limite o serviço que some da fonte ficaria fora do ar para sempre, e
 * as quedas seguintes do mesmo autorizador entrariam na dele.
 */
export const UNREAD_INCIDENT_LIMIT_MS = 24 * 60 * 60_000;

type RoundService = Pick<ServiceStatusDTO, 'id' | 'state' | 'authorizer'>;

/**
 * Soma uma rodada ao arquivo: abre um trecho para o serviço que saiu do ar,
 * guarda o pior estado de um trecho aberto e fecha o trecho do serviço que
 * voltou. "Sem dados" não abre nem fecha nada, até o serviço passar
 * `UNREAD_INCIDENT_LIMIT_MS` sem leitura: aí o trecho termina na última. Com a coleta inteira
 * parada por mais que isso, todos terminam na última rodada. Devolve um objeto novo.
 */
export function recordIncidentRound(
  archive: IncidentArchiveDTO,
  services: readonly RoundService[],
  generatedAt: string
): IncidentArchiveDTO {
  const runs = archive.runs.map((r) => ({ ...r }));
  const open = new Map<string, IncidentRunDTO>();
  const stopped =
    Date.parse(generatedAt) - Date.parse(archive.updatedAt) > UNREAD_INCIDENT_LIMIT_MS;
  for (const r of runs) {
    if (r.end !== null) continue;
    if (stopped) {
      r.lastReadAt ??= archive.updatedAt;
      r.end = r.lastReadAt;
    } else {
      open.set(r.id, r);
    }
  }

  const read = new Set<string>();
  for (const s of services) {
    const current = open.get(s.id);
    if (current && s.state !== 'ERROR') {
      delete current.lastReadAt;
      read.add(s.id);
    }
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
        read.add(s.id);
      } else if (SEVERITY[s.state] > SEVERITY[current.state]) {
        current.state = s.state;
      }
    } else if (current && isUp(s.state)) {
      current.end = generatedAt;
      open.delete(s.id);
    }
  }

  for (const [id, run] of open) {
    if (read.has(id)) continue;
    run.lastReadAt ??= archive.updatedAt;
    if (Date.parse(generatedAt) - Date.parse(run.lastReadAt) > UNREAD_INCIDENT_LIMIT_MS) {
      run.end = run.lastReadAt;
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
