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
