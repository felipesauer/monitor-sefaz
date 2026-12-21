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
 * que terminou há mais de 90 dias sai. Um serviço sem nenhum ponto no histórico
 * está sendo lido pela primeira vez (ou voltou depois de 7 dias): `readSince`.
 */
export function updateIncidentArchive(
  previous: IncidentArchiveDTO,
  history: HistoryFileDTO,
  services: readonly Pick<ServiceStatusDTO, 'id' | 'state' | 'authorizer'>[],
  generatedAt: string
): IncidentArchiveDTO {
  const authorizers = new Map(services.map((s) => [s.id, s.authorizer]));
  const seeded = seedIncidentsFromHistory(previous, history, (id) => authorizers.get(id));
  const next = pruneIncidentArchive(
    recordIncidentRound(seeded, services, generatedAt),
    generatedAt
  );
  // Na primeira coleta todos são novos, e o `since` do arquivo já diz desde quando.
  const started = Date.parse(previous.since) > 0;
  const fresh = started
    ? services.filter((s) => !history.series[s.id]).map((s) => [s.id, generatedAt] as const)
    : [];
  const readSince = { ...previous.readSince, ...Object.fromEntries(fresh) };
  return Object.keys(readSince).length > 0 ? { ...next, readSince } : next;
}
