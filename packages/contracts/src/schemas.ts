import { z } from 'zod';
import { DocumentType, Environment } from '@monitor-sefaz/catalog';
import { STATUS_SOURCES, isKnownStatusSource } from './status-source.js';
import { findDocument, findUf, readFilterList } from './service-filter.js';

// Reexporta os enums de domínio para que o front consuma tudo de um só pacote.
export { DocumentType, Environment } from '@monitor-sefaz/catalog';

/** Enum Zod para os tipos de documento. */
export const documentTypeSchema = z.nativeEnum(DocumentType);

/** Estado normalizado do serviço (espelha `ServiceState` do core). */
export const serviceStateSchema = z.enum([
  'OPERATIONAL',
  'CONTINGENCY',
  'SLOWDOWN',
  'DOWN',
  'ERROR',
]);
export type ServiceStateValue = z.infer<typeof serviceStateSchema>;

/**
 * Origem da medição que VENCEU o consenso por serviço:
 * - `svrs` / `availability`: fontes OFICIAIS (portal SVRS e portal da Receita),
 *   com precedência de estado. `svrs` traz `cStat` real e não mede latência de
 *   rede (pode herdá-la de outra fonte no consenso).
 * - `integranotas`: terceiro mais completo; preenche serviços que as oficiais não
 *   publicam. `latencyMs` aqui é a latência de REDE real do fetch (ms).
 * - `sefapr`: API pública do Monitor Nacional DF-e, da SEFA-PR, com o `cStat` real
 *   dos autorizadores próprios que nenhuma página pública cobre (BP-e e NF3e).
 * - `sefazms`: página oficial de disponibilidade da SEFAZ-MS, com o estado do
 *   webservice de status de cada documento de MS com autorizador próprio; o `cStat`
 *   é derivado do estado, como na Receita.
 * Opcional para compatibilidade com dados gravados antes deste campo; ausente é
 * tratado como `integranotas`.
 */
export const statusSourceSchema = z.enum(STATUS_SOURCES);
export type StatusSourceValue = z.infer<typeof statusSourceSchema>;
export { STATUS_SOURCES, isKnownStatusSource };

/**
 * Leitura tolerante do campo `source`: uma fonte que este contrato ainda não
 * conhece vira `undefined`, em vez de recusar o registro inteiro. Assim uma fonte
 * nova publicada pela coleta não derruba quem lê com uma versão anterior do
 * contrato. Valor que não é texto continua recusado.
 */
const tolerantStatusSourceSchema = z
  .string()
  .transform((value) => (isKnownStatusSource(value) ? value : undefined))
  .pipe(statusSourceSchema.optional());

/** O que a latência de um serviço mede (ver `serviceStatusSchema.latencyKind`). */
export const latencyKindSchema = z.enum(['server', 'source']);
export type LatencyKindValue = z.infer<typeof latencyKindSchema>;

/** De onde saiu a medida de `latencyMs` (ver `serviceStatusSchema.latencyFrom`). */
export const latencyFromSchema = z.enum(['sao-paulo']);
export type LatencyFromValue = z.infer<typeof latencyFromSchema>;

/** Ambiente em formato textual usado na API (contrato em inglês). */
export const environmentSchema = z.enum(['production', 'homologation']);
export type EnvironmentValue = z.infer<typeof environmentSchema>;

/** Converte a chave textual de ambiente para o enum numérico do core. */
export function toEnvironment(value: EnvironmentValue): Environment {
  return value === 'production' ? Environment.Production : Environment.Homologation;
}

/** Converte o enum numérico do core para a chave textual da API. */
export function fromEnvironment(env: Environment): EnvironmentValue {
  return env === Environment.Production ? 'production' : 'homologation';
}

/** Status atual de um serviço (documento+UF), item do snapshot. */
export const serviceStatusSchema = z.object({
  /** Identificador estável `{document}:{uf}` (ex: "NFe:SP"). */
  id: z.string(),
  document: documentTypeSchema,
  uf: z.string(),
  authorizer: z.string(),
  environment: environmentSchema,
  state: serviceStateSchema,
  cStat: z.number().nullable(),
  xMotivo: z.string().nullable(),
  latencyMs: z.number(),
  /**
   * O que `latencyMs` mede. `server`: conexão + handshake TLS com o webservice
   * do autorizador, mediana da última hora. `source` (ou ausente): tempo de
   * baixar a página da fonte de status, igual para as UFs de um documento.
   */
  latencyKind: latencyKindSchema.optional(),
  /**
   * De onde o tempo do servidor foi medido. `sao-paulo`: pelo Worker perto de
   * São Paulo, do início da conexão até o 1º byte da resposta a um ClientHello,
   * mediana da última hora. Ausente: pela própria coleta (GitHub Actions, nos EUA).
   */
  latencyFrom: latencyFromSchema.optional(),
  source: tolerantStatusSourceSchema.optional(),
  error: z.string().nullable(),
  checkedAt: z.string(), // ISO 8601, quando o MONITOR coletou
  /**
   * Horário "HH:MM:SS" em que a própria FONTE verificou o serviço (frescor do
   * dado oficial). Hoje só o SVRS publica; ausente nas demais fontes.
   */
  sourceCheckedAt: z.string().optional(),
});
export type ServiceStatusDTO = z.infer<typeof serviceStatusSchema>;

/** Snapshot completo de um ambiente. */
export const statusSnapshotSchema = z.object({
  environment: environmentSchema,
  generatedAt: z.string(),
  services: z.array(serviceStatusSchema),
});
export type StatusSnapshotDTO = z.infer<typeof statusSnapshotSchema>;

/**
 * Variante TOLERANTE do snapshot para o front consumir fontes que podem evoluir
 * (estado novo, cStat inesperado): um service inválido é DESCARTADO em vez de
 * derrubar todo o snapshot. A API/worker continuam emitindo `statusSnapshotSchema`
 * estrito: esta só relaxa a leitura, degradando em vez de esconder tudo.
 */
export const resilientStatusSnapshotSchema = z.object({
  environment: environmentSchema,
  generatedAt: z.string(),
  services: z
    .array(serviceStatusSchema.nullable().catch(null))
    .transform((items) => items.filter((s): s is ServiceStatusDTO => s !== null)),
});

/** Resumo agregado de disponibilidade. */
export const summaryGroupSchema = z.object({
  key: z.string(),
  total: z.number(),
  operational: z.number(),
  /** Sem leitura; ausente em resumos antigos. */
  unread: z.number().optional(),
  /** % no ar entre os serviços lidos, 0 a 100; 0 se nenhum foi lido. */
  availability: z.number(),
});

/**
 * Saúde de UMA fonte na última coleta. `degraded` sinaliza DRIFT: uma fonte que
 * normalmente cobre a maior parte do catálogo veio muito abaixo do piso: indício
 * de que o portal mudou o HTML e o parser parou de casar, em vez de uma queda real
 * da SEFAZ (que retornaria os serviços com estado DOWN/ERROR, não ausentes).
 */
export const sourceHealthSchema = z.object({
  source: statusSourceSchema,
  official: z.boolean(),
  /** Serviços que a fonte devolveu nesta coleta. */
  collected: z.number(),
  /**
   * Serviços do catálogo nos documentos que a fonte cobre (referência de
   * cobertura); o catálogo inteiro quando a fonte não declara seus documentos.
   */
  expected: z.number(),
  /** collected / expected, 0..1, arredondado a 3 casas. */
  coverage: z.number(),
  /** coverage abaixo do piso → provável drift do portal. */
  degraded: z.boolean(),
});
export type SourceHealthDTO = z.infer<typeof sourceHealthSchema>;

export const summarySchema = z.object({
  environment: environmentSchema,
  generatedAt: z.string(),
  total: z.number(),
  operational: z.number(),
  /** Fora do ar ou instáveis. Quem ficou sem leitura não entra aqui. */
  failing: z.number(),
  /**
   * Serviços sem leitura, porque a fonte do monitor não respondeu. Ausente em
   * resumos antigos, que somavam esses serviços em `failing`.
   */
  unread: z.number().optional(),
  /** % no ar entre os serviços lidos, 0 a 100; 0 se nenhum foi lido. */
  availability: z.number(),
  avgLatencyMs: z.number().nullable(),
  byDocument: z.array(summaryGroupSchema),
  byAuthorizer: z.array(summaryGroupSchema),
  /**
   * Diagnóstico por fonte da última coleta (opcional para retrocompat com
   * summaries antigos que não o traziam). Base do sinal de drift.
   */
  sources: z
    .array(sourceHealthSchema.extend({ source: z.string() }))
    .transform((sources) => sources.filter((s) => isKnownStatusSource(s.source)))
    .pipe(z.array(sourceHealthSchema))
    .optional(),
});
export type SummaryDTO = z.infer<typeof summarySchema>;

/**
 * Tipos de evento de notificação. Cada transição de estado relevante ou sinal
 * operacional vira um destes; os canais (Discord/Slack/...) formatam por tipo.
 * - SERVICE_DOWN/RECOVERED: serviço saiu/voltou ao ar (via `isUp`).
 * - CONTINGENCY_ENTERED/EXITED: entrou/saiu de contingência (SVC). Independente
 *   de DOWN/RECOVERED: contingência conta como "no ar", então os dois podem
 *   coexistir numa mesma coleta.
 * - TECHNICAL_NOTE: nova Nota Técnica publicada (Fase 6).
 * - TECHNICAL_NOTE_REMINDER: faltam poucos dias (7 ou 1, contados no calendário de Brasília)
 *   para a data de homologação ou de produção que a tabela da NT traz (veja `noteEntries`).
 *   `payload.name` ("NF-e e NFC-e, NT 2025.002"), `payload.version`, `payload.kind`
 *   (`homologation` ou `production`), `payload.date` (`AAAA-MM-DD`), `payload.until` (a
 *   tabela diz "até" a data), `payload.daysBefore`, `payload.link`, `payload.documents` e,
 *   quando um aviso do portal mexe nas datas da NT, `payload.notice` (`title`, `link` e
 *   `publishedAt`).
 * - OFFICIAL_PUBLICATION: novo Ajuste SINIEF ou Informe Técnico no Portal da NF-e, ou
 *   mudança na tabela de cClassTrib do IBS/CBS, lidos pelo feed de notícias (a tabela
 *   sai como `technical-report`). `payload.category` (`legislation` ou
 *   `technical-report`), `payload.title`, `payload.link` e `payload.documents`.
 * - SOURCE_DEGRADED/SOURCE_RECOVERED: uma fonte oficial ficou degradada (sinal de
 *   drift, Fase 8) ou voltou a cobrir o esperado.
 * - DAILY_DIGEST: resumo periódico de saúde (Fase 7).
 * - COLLECTION_STALE: a coleta parou: o Worker, ou a API no self-host, não vê rodada
 *   nova há tempo demais. `payload.minutesSince` e, quando se sabe,
 *   `payload.lastCollectionAt` dizem desde quando; o self-host manda também
 *   `payload.environment`.
 * - COLLECTION_RECOVERED: a coleta voltou depois de parar. `payload.lastCollectionAt` é a
 *   última rodada antes da parada, quando houve uma, e `payload.minutes`, quanto tempo ela
 *   durou; o self-host manda também `payload.environment`.
 * - BRAZIL_PROBE_STALE: a medida de latência feita de São Paulo parou de chegar.
 *   `payload.lastMeasuredAt`, `payload.minutesSince` e `payload.reason` dizem
 *   desde quando e o último erro.
 * - BRAZIL_PROBE_RECOVERED: a medida de São Paulo voltou depois de um BRAZIL_PROBE_STALE.
 *   `payload.lastMeasuredAt` é a última medida antes da parada, e `payload.minutes`, quanto
 *   tempo ela durou.
 * - NFSE_DOWN/NFSE_RECOVERED: uma API de produção do Sistema Nacional da NFS-e
 *   (Sefin Nacional ou ADN) caiu ou voltou. A queda só vale depois de duas
 *   rodadas seguidas fora do ar. `serviceId` é `NFSe:{api}` e `payload.api`,
 *   `payload.name`, `payload.since` (início da queda), `payload.until` (só na
 *   volta) e `payload.detail` (o motivo, na queda) dizem o resto.
 * - MAINTENANCE_ANNOUNCED: o Portal DF-e do SVRS anunciou uma parada com data. Um evento
 *   por parada (um aviso com duas datas são duas). `payload.documents`, `payload.date`
 *   (`AAAA-MM-DD`, em Brasília), `payload.start` e `payload.end` (ISO 8601 ou `null`),
 *   `payload.title`, `payload.link`, `payload.agency` e `payload.outageId` (o `id` da
 *   parada no `maintenance.json`).
 * - MAINTENANCE_CHANGED: uma parada anunciada mudou de dia ou de horário
 *   (`payload.change` `rescheduled`, com o horário antigo em `payload.previous`) ou saiu da
 *   agenda do portal antes de acontecer (`cancelled`, com o horário que tinha). Os outros
 *   campos são os do MAINTENANCE_ANNOUNCED.
 */
export const notificationEventTypeSchema = z.enum([
  'SERVICE_DOWN',
  'SERVICE_RECOVERED',
  'CONTINGENCY_ENTERED',
  'CONTINGENCY_EXITED',
  'TECHNICAL_NOTE',
  'TECHNICAL_NOTE_REMINDER',
  'OFFICIAL_PUBLICATION',
  'SOURCE_DEGRADED',
  'SOURCE_RECOVERED',
  'DAILY_DIGEST',
  'COLLECTION_STALE',
  'COLLECTION_RECOVERED',
  'BRAZIL_PROBE_STALE',
  'BRAZIL_PROBE_RECOVERED',
  'NFSE_DOWN',
  'NFSE_RECOVERED',
  'MAINTENANCE_ANNOUNCED',
  'MAINTENANCE_CHANGED',
]);
export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

/**
 * Um evento de notificação. Campos específicos são opcionais porque variam por
 * tipo: transições de serviço preenchem serviceId/uf/document/estados; um digest
 * ou uma nota técnica usam `payload` livre.
 */
export const notificationEventSchema = z.object({
  type: notificationEventTypeSchema,
  /** `{document}:{uf}` quando o evento é de um serviço específico. */
  serviceId: z.string().optional(),
  uf: z.string().optional(),
  document: documentTypeSchema.optional(),
  previousState: serviceStateSchema.optional(),
  currentState: serviceStateSchema.optional(),
  cStat: z.number().nullable().optional(),
  /** Fonte associada (ex.: qual fonte degradou em SOURCE_DEGRADED). */
  source: tolerantStatusSourceSchema.optional(),
  /** ISO 8601, quando o evento foi detectado. */
  occurredAt: z.string(),
  /** Dados livres por tipo (ex.: título/link de NT, números do digest). */
  payload: z.record(z.string(), z.unknown()).optional(),
});
export type NotificationEventDTO = z.infer<typeof notificationEventSchema>;

/** Uma Nota Técnica conhecida (persistida para dedup entre coletas). */
export const technicalNoteSchema = z.object({
  title: z.string(),
  link: z.string().nullable(),
  /** ISO 8601, quando o monitor viu esta NT pela primeira vez. */
  firstSeenAt: z.string(),
  /**
   * Documento a que a NT se refere. Opcional porque os arquivos de antes de
   * dez/2026 só tinham a lista da NF-e e não guardavam o documento: ausente, é NF-e.
   */
  document: documentTypeSchema.optional(),
  /** Data de publicação (`AAAA-MM-DD`) que o portal informa; `null` quando não informa. */
  publishedAt: z.string().nullable().optional(),
});
export type TechnicalNoteDTO = z.infer<typeof technicalNoteSchema>;

/** Arquivo com as NTs já vistas (fonte da dedup), que passa de uma coleta à outra no cache do Actions. */
export const technicalNotesFileSchema = z.object({
  updatedAt: z.string(),
  notes: z.array(technicalNoteSchema),
});
export type TechnicalNotesFileDTO = z.infer<typeof technicalNotesFileSchema>;

/**
 * Estado persistido do notificador entre execuções do collector (no cache do Actions).
 * Hoje guarda só a data (YYYY-MM-DD UTC) do último resumo diário enviado, para
 * o digest ser idempotente por dia mesmo com o cron irregular do Actions.
 */
export const notifierStateSchema = z.object({
  lastDigestDate: z.string().nullable(),
  /** Último aviso de BRAZIL_PROBE_STALE entregue (ISO), para não repetir a cada coleta. */
  brazilProbeAlertedAt: z.string().nullable().optional(),
});
export type NotifierStateDTO = z.infer<typeof notifierStateSchema>;

/** Períodos suportados pela consulta de histórico curto. */
// Com a coleta a cada 5 minutos, 6h rendem ~72 pontos. '1h' fica de fora: são
// ~12 pontos, pouco para o uptime dizer alguma coisa.
export const historyPeriodSchema = z.enum(['6h', '24h', '72h']);
export type HistoryPeriod = z.infer<typeof historyPeriodSchema>;

/** Ponto da série temporal de histórico curto. */
export const historyPointSchema = z.object({
  timestamp: z.string(),
  state: serviceStateSchema,
  cStat: z.number().nullable(),
  latencyMs: z.number(),
  source: tolerantStatusSourceSchema.optional(),
});
export type HistoryPointDTO = z.infer<typeof historyPointSchema>;

export const historyResponseSchema = z.object({
  id: z.string(),
  period: historyPeriodSchema,
  points: z.array(historyPointSchema),
});
export type HistoryResponseDTO = z.infer<typeof historyResponseSchema>;

/**
 * Arquivo de histórico estático (gerado pelo GitHub Actions e lido
 * pela SPA no modo estático). Mapeia o id do serviço para sua série de pontos.
 */
export const historyFileSchema = z.object({
  updatedAt: z.string(),
  /** `{ "NFe:SP": [ {timestamp,state,cStat,latencyMs}, ... ] }` */
  series: z.record(z.string(), z.array(historyPointSchema)),
});
export type HistoryFileDTO = z.infer<typeof historyFileSchema>;

/** Disponibilidade agregada de um serviço em um período. */
export const uptimeResponseSchema = z.object({
  id: z.string(),
  period: historyPeriodSchema,
  /** % no ar entre as checagens com leitura, 0 a 100; 0 se nenhuma teve (`totalChecks` 0). */
  uptime: z.number(),
  /** Checagens com leitura. As que ficaram sem dados (`ERROR`) não entram. */
  totalChecks: z.number(),
  operationalChecks: z.number(),
  avgLatencyMs: z.number().nullable(),
});
export type UptimeResponseDTO = z.infer<typeof uptimeResponseSchema>;

/** Incidente derivado de transições para estado não-operacional. */
export const incidentSchema = z.object({
  serviceId: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  worstState: serviceStateSchema,
  lastMotivo: z.string().nullable(),
});
export type IncidentDTO = z.infer<typeof incidentSchema>;

const INVALID_UF_FILTER = 'uf inválida: use a sigla do estado, como MT ou SP';
const INVALID_DOCUMENT_FILTER = `document inválido: use ${Object.values(DocumentType).join(', ')}`;

/** Parâmetros de query do endpoint de status. */
export const statusQuerySchema = z.object({
  env: environmentSchema.default('production'),
  document: z
    .string({ error: INVALID_DOCUMENT_FILTER })
    .transform((raw, ctx) => {
      const document = findDocument(raw);
      if (document !== null) return document;
      ctx.addIssue({ code: 'custom', message: INVALID_DOCUMENT_FILTER });
      return z.NEVER;
    })
    .optional(),
  uf: z
    .string({ error: INVALID_UF_FILTER })
    .transform((raw, ctx) => {
      const uf = findUf(raw);
      if (uf !== null) return uf;
      ctx.addIssue({ code: 'custom', message: INVALID_UF_FILTER });
      return z.NEVER;
    })
    .optional(),
});
export type StatusQuery = z.infer<typeof statusQuerySchema>;

function listFilterSchema<T>(find: (raw: string) => T | null, error: string) {
  return z
    .union([z.string(), z.array(z.string()).min(1)], { error })
    .transform((raw, ctx) => {
      const values = readFilterList(typeof raw === 'string' ? [raw] : raw, find);
      if ('invalid' in values) {
        ctx.addIssue({ code: 'custom', message: `${error} (valor inválido: ${values.invalid})` });
        return z.NEVER;
      }
      return values;
    })
    .optional();
}

/** Query da lista de status; mantém o schema de valor único para as demais rotas e consumidores. */
export const statusListQuerySchema = statusQuerySchema.extend({
  document: listFilterSchema(findDocument, INVALID_DOCUMENT_FILTER),
  uf: listFilterSchema(findUf, INVALID_UF_FILTER),
});
export type StatusListQuery = z.infer<typeof statusListQuerySchema>;

export const historyQuerySchema = z.object({
  env: environmentSchema.default('production'),
  period: historyPeriodSchema.default('24h'),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
