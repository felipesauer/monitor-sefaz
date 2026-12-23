import type {
  IncidentArchiveDTO,
  MaintenanceFileDTO,
  ServiceStatusDTO,
  StatusSnapshotDTO,
  TechnicalNotesFileDTO,
} from '@monitor-sefaz/contracts';
import { DocumentType, STATUS_SOURCES } from '@monitor-sefaz/contracts/lite';

/**
 * Conferência do formato dos dados que a home lê (status, resumo, Notas
 * Técnicas, paradas anunciadas e ocorrências), sem o Zod. A home carregava a biblioteca de validação inteira
 * (~137 KB) só para isso, antes de poder desenhar qualquer número. As regras
 * aqui são as mesmas dos schemas de `@monitor-sefaz/contracts`, campo a campo;
 * o teste `homeShapes.test.ts` confere as duas contra os mesmos casos. As
 * outras páginas continuam validando com o Zod, que só carrega quando alguém
 * as abre.
 */

type Check = (value: unknown) => boolean;

const isString: Check = (v) => typeof v === 'string';
const isNumber: Check = (v) => typeof v === 'number' && !Number.isNaN(v);
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const oneOf = (values: readonly string[]): Check => {
  const set = new Set(values);
  return (v) => typeof v === 'string' && set.has(v);
};
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries(fields).every(([key, check]) => check(v[key]));
const arrayOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);

const ENVIRONMENTS = ['production', 'homologation'] as const;
const STATES = ['OPERATIONAL', 'CONTINGENCY', 'SLOWDOWN', 'DOWN', 'ERROR'] as const;
const isKnownSource = oneOf(STATUS_SOURCES);
const isDocument = oneOf(Object.values(DocumentType));
const isEnvironment = oneOf(ENVIRONMENTS);

const isService = shape({
  id: isString,
  document: isDocument,
  uf: isString,
  authorizer: isString,
  environment: isEnvironment,
  state: oneOf(STATES),
  cStat: nullable(isNumber),
  xMotivo: nullable(isString),
  latencyMs: isNumber,
  latencyKind: optional(oneOf(['server', 'source'])),
  latencyFrom: optional(oneOf(['sao-paulo'])),
  source: optional(isString),
  error: nullable(isString),
  checkedAt: isString,
  sourceCheckedAt: optional(isString),
});

/**
 * Snapshot de status tolerante, como `resilientStatusSnapshotSchema`: um
 * serviço fora do formato é descartado em vez de derrubar o snapshot inteiro.
 * Devolve `null` quando o próprio snapshot está fora do formato.
 */
export function readStatusSnapshot(raw: unknown): StatusSnapshotDTO | null {
  if (
    !isObject(raw) ||
    !isEnvironment(raw.environment) ||
    !isString(raw.generatedAt) ||
    !Array.isArray(raw.services)
  ) {
    return null;
  }
  return {
    environment: raw.environment as StatusSnapshotDTO['environment'],
    generatedAt: raw.generatedAt as string,
    services: (raw.services as unknown[]).filter(isService).map(withKnownSource),
  };
}

/**
 * Como o `source` tolerante do contrato: a fonte que esta versão não conhece sai
 * do serviço, e o serviço fica. Uma fonte nova na coleta não esconde o serviço.
 */
function withKnownSource(service: unknown): ServiceStatusDTO {
  const { source, ...rest } = service as Record<string, unknown>;
  return (isKnownSource(source) ? { ...rest, source } : rest) as unknown as ServiceStatusDTO;
}

/**
 * Snapshot ESTRITO, como `statusSnapshotSchema.parse`: qualquer serviço fora do
 * formato lança. É o da fonte ao vivo, que precisa lançar para o modo híbrido
 * cair no estático.
 */
export function asStatusSnapshot(raw: unknown): StatusSnapshotDTO {
  const snapshot = readStatusSnapshot(raw);
  if (!snapshot || snapshot.services.length !== (raw as { services: unknown[] }).services.length) {
    throw new Error('snapshot de status em formato inesperado');
  }
  return snapshot;
}

const isTechnicalNotesFile = shape({
  updatedAt: isString,
  notes: arrayOf(
    shape({
      title: isString,
      link: nullable(isString),
      firstSeenAt: isString,
      document: optional(isDocument),
      publishedAt: optional(nullable(isString)),
    })
  ),
});

/** Arquivo de Notas Técnicas; formato errado lança, como o parse do Zod. */
export function asTechnicalNotes(raw: unknown): TechnicalNotesFileDTO {
  if (!isTechnicalNotesFile(raw)) throw new Error('Notas Técnicas em formato inesperado');
  return raw as TechnicalNotesFileDTO;
}

const isDay: Check = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

const maintenanceNotice = {
  title: isString,
  link: nullable(isString),
  agency: nullable(isString),
  documents: arrayOf(isDocument),
  publishedAt: isDay,
};

const isMaintenanceFile = shape({
  updatedAt: isString,
  window: nullable(
    shape({
      status: oneOf(['clear', 'notice']),
      text: isString,
      sunday: isDay,
      readAt: isString,
    })
  ),
  outages: arrayOf(
    shape({
      ...maintenanceNotice,
      id: isString,
      text: isString,
      date: isDay,
      start: nullable(isString),
      end: nullable(isString),
    })
  ),
  notices: arrayOf(shape(maintenanceNotice)),
});

/** Arquivo das paradas anunciadas; formato errado lança, e a tela usa a janela de sempre. */
export function asMaintenance(raw: unknown): MaintenanceFileDTO {
  if (!isMaintenanceFile(raw)) throw new Error('paradas anunciadas em formato inesperado');
  return raw as MaintenanceFileDTO;
}

const isIncidentArchive = shape({
  v: (v) => v === 1,
  since: isString,
  updatedAt: isString,
  runs: arrayOf(
    shape({
      id: isString,
      authorizer: isString,
      state: oneOf(STATES),
      start: isString,
      end: nullable(isString),
      lastReadAt: optional(isString),
    })
  ),
  readSince: optional((v) => isObject(v) && Object.values(v).every(isString)),
});

/** Arquivo de ocorrências; formato errado lança, para a tela não dizer que nada caiu. */
export function asIncidentArchive(raw: unknown): IncidentArchiveDTO {
  if (!isIncidentArchive(raw)) throw new Error('arquivo de ocorrências em formato inesperado');
  return raw as IncidentArchiveDTO;
}
