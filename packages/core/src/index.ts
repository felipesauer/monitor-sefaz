// Reexporta os enums/tipos de domínio do catalog (conveniência para consumidores)
export { DocumentType, Environment } from '@monitor-sefaz/catalog';
export type { UF, AuthorizerCode } from '@monitor-sefaz/catalog';

// Domínio
export * from './domain/types.js';
export * from './domain/errors.js';
export { backoffMs, defaultSleeper, type Sleeper } from './domain/retry.js';

// Envelopes (Strategy por documento)
export type { EnvelopeBuilder, EnvelopeParams } from './envelopes/EnvelopeBuilder.js';
export {
  NFeStatusEnvelopeBuilder,
  NFCeStatusEnvelopeBuilder,
} from './envelopes/NFeStatusEnvelopeBuilder.js';
export { CTeStatusEnvelopeBuilder } from './envelopes/CTeStatusEnvelopeBuilder.js';
export { MDFeStatusEnvelopeBuilder } from './envelopes/MDFeStatusEnvelopeBuilder.js';
export { DCeStatusEnvelopeBuilder } from './envelopes/DCeStatusEnvelopeBuilder.js';
export { BPeStatusEnvelopeBuilder } from './envelopes/BPeStatusEnvelopeBuilder.js';
export { NFComStatusEnvelopeBuilder } from './envelopes/NFComStatusEnvelopeBuilder.js';
export { NF3eStatusEnvelopeBuilder } from './envelopes/NF3eStatusEnvelopeBuilder.js';

// Parsers
export type { ResponseParser, ParsedStatus } from './parsers/ResponseParser.js';
export { AbstractRetConsParser } from './parsers/AbstractRetConsParser.js';
export { NFeStatusParser, NFCeStatusParser } from './parsers/NFeStatusParser.js';
export {
  CTeStatusParser,
  MDFeStatusParser,
  DCeStatusParser,
  BPeStatusParser,
  NFComStatusParser,
  NF3eStatusParser,
} from './parsers/DocumentStatusParsers.js';

// Checker
export type {
  SoapClient,
  SoapResponse,
  SoapRequestOptions,
  ClientCertificate,
  AxiosSoapClientOptions,
} from './checker/SoapClient.js';
export { AxiosSoapClient } from './checker/SoapClient.js';
export { sefazCertificates } from './http/trustedRoots.js';
export { StatusClassifier } from './checker/StatusClassifier.js';
export { StatusChecker, type StatusCheckerOptions } from './checker/StatusChecker.js';
export { BatchChecker } from './checker/BatchChecker.js';

// Registry / Factory
export type { AuthorizerRegistry } from './registry/AuthorizerRegistry.js';
export { CatalogAuthorizerRegistry } from './registry/AuthorizerRegistry.js';
export { CheckerFactory, type CheckerFactoryDeps } from './registry/CheckerFactory.js';

// Relatório
export { StatusReport, type StatusSummary } from './report/StatusReport.js';

// Disponibilidade (scraping da página oficial, sem certificado A1)
export {
  AvailabilityParser,
  AVAILABILITY_MAX_AGE_MS,
  DOCUMENT_COLUMNS,
  readCheckedAt,
  type AvailabilityRow,
  type AvailabilityParseResult,
  type AvailabilityOperationsRow,
  type ColumnLayout,
} from './availability/AvailabilityParser.js';
export {
  HttpAvailabilityProvider,
  HOMOLOGATION_AVAILABILITY_URLS,
  AVAILABILITY_URLS,
} from './availability/AvailabilityProvider.js';
export {
  AvailabilityCollector,
  type CollectedStatus,
  type StatusSource,
  type AvailabilityProviderLike,
} from './availability/AvailabilityCollector.js';

// Fonte IntegraNotas (API JSON pública) + collector híbrido
export {
  IntegraNotasProvider,
  INTEGRANOTAS_DOCUMENTS,
  mapIntegraNotasState,
  type IntegraNotasRow,
  type IntegraNotasFetcher,
} from './integranotas/IntegraNotasProvider.js';
export { IntegraNotasCollector } from './integranotas/IntegraNotasCollector.js';
export { createHttpIntegraNotasFetcher } from './integranotas/httpFetcher.js';
export { HybridCollector, type StatusCollectorLike } from './integranotas/HybridCollector.js';

// Fonte SEFA-PR (API pública do Monitor Nacional DF-e, autorizadores próprios)
export {
  SefaPrParser,
  mapSefaPrState,
  type SefaPrAuthorizerStatus,
} from './sefapr/SefaPrParser.js';
export {
  SefaPrProvider,
  SEFAPR_DOCUMENTS,
  SEFAPR_STATUS_URL,
  type SefaPrFetcher,
} from './sefapr/SefaPrProvider.js';
export { SefaPrCollector, SEFAPR_MAX_AGE_MS } from './sefapr/SefaPrCollector.js';
export { createHttpSefaPrFetcher } from './sefapr/httpFetcher.js';
export {
  withSefaPrBreaker,
  type SefaPrBreakerState,
  type SefaPrBreakerStore,
} from './sefapr/circuitBreaker.js';

// Fonte SEFAZ-MS (página oficial de disponibilidade, documentos de MS)
export {
  SefazMsParser,
  mapSefazMsState,
  SEFAZMS_MODELS,
  type SefazMsServiceStatus,
} from './sefazms/SefazMsParser.js';
export {
  SefazMsCollector,
  SEFAZMS_MAX_AGE_MS,
  SEFAZMS_STATUS_URL,
  type SefazMsFetcher,
  type SefazMsReadingStore,
} from './sefazms/SefazMsCollector.js';
export { createHttpSefazMsFetcher } from './sefazms/httpFetcher.js';

// Fonte SVRS (portal oficial de disponibilidade, sem certificado A1)
export {
  SvrsParser,
  type SvrsAuthorizer,
  type SvrsWebService,
  type SvrsAuthorizerStatus,
} from './svrs/SvrsParser.js';
export { SvrsProvider, SVRS_URLS, type SvrsFetcher } from './svrs/SvrsProvider.js';
export { createHttpSvrsFetcher } from './svrs/httpFetcher.js';
export { SvrsCollector, SVRS_MAX_AGE_MS } from './svrs/SvrsCollector.js';

// Consenso multi-fonte (precedência oficial)
export {
  ConsensusCollector,
  type ConsensusSource,
  type SourceHealth,
  type ConsensusResult,
} from './consensus/ConsensusCollector.js';

export { PROJECT_USER_AGENT } from './http/portalClient.js';
export {
  createHttpPageFetcher,
  type PageFetcher,
  type PageFetcherOptions,
} from './http/pageFetcher.js';

// Notas Técnicas (listas de conteúdo dos portais, por documento)
export {
  parseTechnicalNotes,
  parseSvrsTechnicalNotes,
  parseSvrsPublications,
  parseSvrsMaintenanceWindow,
  publishedAtFromTitle,
  type TechnicalNote,
  type ParsedTechnicalNote,
  type SvrsPublication,
} from './technical-notes/TechnicalNotesParser.js';
export {
  TechnicalNotesProvider,
  TECHNICAL_NOTES_URL,
  TECHNICAL_NOTES_SOURCES,
  ctePortalDocumentOf,
  type TechnicalNotesFetcher,
  type TechnicalNotesSource,
  type TechnicalNotesResult,
} from './technical-notes/TechnicalNotesProvider.js';
export {
  createHttpTechnicalNotesFetcher,
  createHttpPdfFetcher,
  type PdfFetcher,
} from './technical-notes/httpFetcher.js';

// Camada de detalhe por autorizador × ambiente × serviço
export {
  DetailCollector,
  recordingSvrsFetcher,
  type AuthorizerDetail,
  type OperationStatus,
  type PageLog,
  type HomologationFetcher,
} from './detail/DetailCollector.js';

// NFS-e Nacional (Sefin Nacional e ADN): medição das APIs, janela de 7 dias, quedas e avisos
export {
  NFSE_APIS,
  NFSE_CONFIRM_GAP_MS,
  NFSE_CONFIRM_ROUNDS,
  NFSE_MTLS_DETAIL,
  NFSE_SLOW_MS,
  NFSE_STEP_MINUTES,
  NFSE_TIMEOUT_MS,
  NFSE_UNREAD_DETAIL,
  NFSE_WINDOW_MS,
  checkNfse,
  classifyNfse,
  confirmNfse,
  describeNfse,
  isCertificateAlert,
  nfseEvents,
  nfseFile,
  nfseHostKey,
  nfseIncidents,
  nfseStates,
  parseNfseWindow,
  probeNfseUrl,
  recordNfse,
  type NfseApi,
  type NfseEnvironment,
  type NfseEvent,
  type NfseFile,
  type NfseIncident,
  type NfseProbeResult,
  type NfseReach,
  type NfseReachResult,
  type NfseSample,
  type NfseService,
  type NfseStatus,
  type NfseWindowFile,
} from './nfse/nfse.js';
