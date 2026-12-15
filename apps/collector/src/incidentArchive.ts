import { existsSync, readFileSync } from 'node:fs';
import {
  emptyIncidentArchive,
  incidentArchiveSchema,
  pruneIncidentArchive,
  recordIncidentRound,
  seedIncidentsFromHistory,
  type HistoryFileDTO,
  type IncidentArchiveDTO,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';

/** Lê o incidents.json da coleta anterior; ausente ou ilegível, começa vazio. */
export function loadIncidentArchive(path: string): IncidentArchiveDTO {
  if (!existsSync(path)) return emptyIncidentArchive();
  try {
    return incidentArchiveSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyIncidentArchive();
  }
}

/**
 * O incidents.json desta coleta: na primeira vez, os 7 dias do history.json
 * servem de semente; depois a rodada atual abre, agrava ou fecha trechos, e o
 * que terminou há mais de 90 dias sai.
 */
export function updateIncidentArchive(
  previous: IncidentArchiveDTO,
  history: HistoryFileDTO,
  services: readonly Pick<ServiceStatusDTO, 'id' | 'state' | 'authorizer'>[],
  generatedAt: string
): IncidentArchiveDTO {
  const authorizers = new Map(services.map((s) => [s.id, s.authorizer]));
  const seeded = seedIncidentsFromHistory(previous, history, (id) => authorizers.get(id));
  return pruneIncidentArchive(recordIncidentRound(seeded, services, generatedAt), generatedAt);
}
