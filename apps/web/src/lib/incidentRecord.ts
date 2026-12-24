import type {
  IncidentArchiveDTO,
  IncidentRunDTO,
  NfseFileDTO,
  NfseIncidentDTO,
} from '@monitor-sefaz/contracts';
import { MERGE_MS, type Incident } from './incidents.js';
import { INCIDENT, pageHref, pagePath } from './pages.js';

/** Título da página enquanto não há uma ocorrência na tela (e o do HTML pré-renderizado). */
export const INCIDENT_PAGE_TITLE = 'Registro de ocorrência | Monitor SEFAZ';

type IncidentKey = Pick<Incident, 'document' | 'authorizer' | 'start' | 'recordStart'>;

/**
 * O identificador de uma ocorrência no endereço: "CTe-SVRS-20261215T1605Z", o documento,
 * o autorizador e o início (UTC, sem depender do fuso que o navegador conhece).
 *
 * Só entra o que não muda: a coleta nunca reescreve o início de um trecho, e um serviço
 * que cai depois só se junta à ocorrência com um início mais novo. O estado (pode piorar),
 * o fim e a lista de UFs ficam de fora. Duas ocorrências do mesmo autorizador e documento
 * começam com mais de 15 minutos entre elas, então o minuto basta.
 */
export function incidentId(incident: IncidentKey): string {
  return `${incident.document}-${incident.authorizer}-${minuteUtc(incident.recordStart ?? incident.start)}`;
}

/** "20261215T1605Z". */
function minuteUtc(at: number | string): string {
  return `${new Date(at).toISOString().slice(0, 16).replace(/[-:]/g, '')}Z`;
}

/**
 * O link do registro. A ocorrência vai no `#`: o HTML é um arquivo só (as ocorrências
 * mudam a cada coleta, e o site é estático), e o roteador do site já leva o `#` junto.
 */
export function incidentHref(incident: IncidentKey): string {
  return `${pageHref(INCIDENT)}#${incidentId(incident)}`;
}

/** A ocorrência de um identificador; `undefined` se ela não está no arquivo. */
export function findIncident(incidents: readonly Incident[], id: string): Incident | undefined {
  return incidents.find((i) => incidentId(i) === id);
}

/** Um trecho da ocorrência num estado. */
export interface IncidentPart {
  uf: string;
  state: IncidentRunDTO['state'];
  start: number;
  end: number | null;
  /** Como na ocorrência: só no trecho que terminou por falta de leitura. */
  lastReadAt?: number;
}

/**
 * Os trechos que formam a ocorrência, por UF e início. Uma queda do SVRS junta vários
 * estados, e cada um pode ter caído e voltado numa hora diferente: quem justifica uma
 * nota precisa do horário do estado dela.
 */
export function incidentParts(archive: IncidentArchiveDTO, incident: Incident): IncidentPart[] {
  const parts: IncidentPart[] = [];
  for (const run of archive.runs) {
    const [document, uf] = run.id.split(':') as [string, string];
    const start = Date.parse(run.start);
    const end = run.end === null ? null : Date.parse(run.end);
    if (document !== incident.document || run.authorizer !== incident.authorizer) continue;
    // Um trecho fora daqui, do mesmo autorizador e documento, é de outra ocorrência.
    if (!(start >= incident.start && start <= (incident.end ?? Number.POSITIVE_INFINITY))) continue;
    if (Number.isNaN(end)) continue;
    parts.push({
      uf,
      state: run.state,
      start,
      end,
      ...(end !== null && run.lastReadAt !== undefined ? { lastReadAt: end } : {}),
    });
  }
  return parts.sort((a, b) => a.uf.localeCompare(b.uf) || a.start - b.start);
}

/**
 * A ocorrência já vinha de antes do que o arquivo cobre: ela pode ter começado antes, ou
 * ter trechos que já saíram dos 90 dias (até `MERGE_MS` antes do que sobrou dela).
 */
export function startsAtArchiveEdge(archive: IncidentArchiveDTO, incident: Incident): boolean {
  return incident.start <= Date.parse(archive.since) + MERGE_MS;
}

const NFSE_PREFIX = 'NFSe-';

/** O identificador é de uma queda da NFS-e Nacional, que vem do `nfse.json`? */
export function isNfseIncidentId(id: string | null): id is string {
  return id !== null && id.startsWith(NFSE_PREFIX);
}

/**
 * O identificador de uma queda da NFS-e Nacional: "NFSe-sefin-20261215T1605Z", a API e o
 * início. Duas quedas da mesma API têm ao menos uma rodada no ar entre elas, e cada uma
 * dura duas rodadas ou mais, então o minuto basta.
 */
export function nfseIncidentId(incident: Pick<NfseIncidentDTO, 'id' | 'start'>): string {
  return `${NFSE_PREFIX}${incident.id}-${minuteUtc(incident.start)}`;
}

/** O caminho do registro de uma queda da NFS-e, sem a base: serve ao RSS, que junta a dele. */
export function nfseIncidentPath(incident: Pick<NfseIncidentDTO, 'id' | 'start'>): string {
  return `${pagePath(INCIDENT)}#${nfseIncidentId(incident)}`;
}

export function nfseIncidentHref(incident: Pick<NfseIncidentDTO, 'id' | 'start'>): string {
  return `${pageHref(INCIDENT)}#${nfseIncidentId(incident)}`;
}

/** A queda da NFS-e de um identificador; `undefined` se ela não está no arquivo. */
export function findNfseIncident(file: NfseFileDTO, id: string): NfseIncidentDTO | undefined {
  return file.incidents?.find(
    (i) => Number.isFinite(Date.parse(i.start)) && nfseIncidentId(i) === id
  );
}

/** O tempo que a coleta guarda das medições da NFS-e. */
const NFSE_WINDOW_MS = 7 * 86_400_000;

/**
 * A queda encosta no começo dos 7 dias: as medições de antes já saíram do arquivo, e ela
 * pode ter começado antes do início mostrado.
 */
export function startsAtNfseEdge(file: NfseFileDTO, incident: NfseIncidentDTO): boolean {
  return Date.parse(incident.start) <= Date.parse(file.measuredAt) - NFSE_WINDOW_MS + MERGE_MS;
}
