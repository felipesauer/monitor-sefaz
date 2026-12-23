import type { IncidentArchiveDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { recordIncidentRound } from '@monitor-sefaz/contracts/lite';
import type { HistorySeries } from '../api/DataSource.js';
import { deriveIncidents, incidentsFromArchive, type Incident } from './incidents.js';
import { isStale } from './time.js';

const RECENT_MS = 72 * 3_600_000;

/**
 * As ocorrências das últimas 72 horas, para a home: as do `incidents.json`, o mesmo arquivo
 * de `/ocorrencias/`, que tem o começo e o fim exatos.
 *
 * O arquivo chega com a publicação do site, minutos depois do status ao vivo. A leitura do
 * status mais nova que ele é somada como a coleta faria: sem isso, a home diria "com
 * problema agora" e, logo abaixo, que nada caiu.
 *
 * Sem arquivo (o self-host não o tem) ou com ele parado, valem as séries de um ponto por
 * hora. `undefined` quando é preciso delas e elas não chegaram: não dá para dizer nada.
 */
export function recentIncidents(
  archive: IncidentArchiveDTO,
  status: StatusSnapshotDTO,
  series: HistorySeries | undefined
): Incident[] | undefined {
  const end = Date.parse(status.generatedAt);
  const since = end - RECENT_MS;
  const updatedAt = Date.parse(archive.updatedAt);
  if (Date.parse(archive.since) > 0 && !isStale(updatedAt, end)) {
    const current =
      updatedAt < end ? recordIncidentRound(archive, status.services, status.generatedAt) : archive;
    // O corte vem depois da junção: tirar antes o estado que já voltou mudaria o começo da
    // ocorrência que ele divide com os outros.
    return incidentsFromArchive(current).filter(
      (i) => (i.end ?? Number.POSITIVE_INFINITY) >= since
    );
  }
  if (!series) return undefined;
  const authorizer = new Map(status.services.map((s) => [s.id, s.authorizer]));
  return deriveIncidents(series, (id) => authorizer.get(id), since);
}
