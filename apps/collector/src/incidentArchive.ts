import {
  emptyIncidentArchive,
  incidentRunSchema,
  pruneIncidentArchive,
  recordIncidentRound,
  seedIncidentsFromHistory,
  type HistoryFileDTO,
  type IncidentArchiveDTO,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { stringOr, isRecord, keepValid, loadStateFile, type Warn } from './stateFile.js';

/**
 * Lê o incidents.json da coleta anterior, sem os trechos que não validam; ausente
 * ou ilegível, começa vazio.
 */
export function loadIncidentArchive(path: string, warn?: Warn): IncidentArchiveDTO {
  return loadStateFile(
    path,
    emptyIncidentArchive,
    (raw, dropped) => {
      if (raw.v !== 1 || !Array.isArray(raw.runs)) return null;
      const { valid: runs, dropped: invalid } = keepValid(incidentRunSchema, raw.runs);
      dropped('trecho(s)', invalid);
      const updatedAt = stringOr(raw.updatedAt, emptyIncidentArchive().updatedAt);
      // Sem o início da cobertura, vale o do trecho mais antigo: a data zero faria a
      // coleta tratar o arquivo como novo.
      const oldest = runs.map((r) => r.start).sort()[0] ?? updatedAt;
      const readSince = isRecord(raw.readSince)
        ? Object.fromEntries(
            Object.entries(raw.readSince).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string'
            )
          )
        : undefined;
      return {
        v: 1,
        since: stringOr(raw.since, oldest),
        updatedAt,
        runs,
        ...(readSince ? { readSince } : {}),
      };
    },
    warn
  );
}

/**
 * O incidents.json desta coleta: na primeira vez, os 7 dias do history.json
 * servem de semente; depois a rodada atual abre, agrava ou fecha trechos, e o
 * que terminou há mais de 90 dias sai. Um serviço sem nenhum ponto no histórico
 * está sendo lido pela primeira vez (ou voltou depois de 7 dias): `readSince`. Um histórico
 * vazio não diz isso de ninguém: é o arquivo que se perdeu ou não deu para ler.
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
  const started = Date.parse(previous.since) > 0 && Object.keys(history.series).length > 0;
  const fresh = started
    ? services.filter((s) => !history.series[s.id]).map((s) => [s.id, generatedAt] as const)
    : [];
  const readSince = { ...previous.readSince, ...Object.fromEntries(fresh) };
  return Object.keys(readSince).length > 0 ? { ...next, readSince } : next;
}
