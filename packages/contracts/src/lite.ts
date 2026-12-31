/**
 * Entrada `@monitor-sefaz/contracts/lite`: só as funções e constantes que não
 * dependem do Zod. É o que o site importa nos componentes, para a página não
 * carregar a biblioteca de validação só por causa de `isUp` ou `PERIOD_MS`.
 * Os schemas continuam na entrada principal.
 */
export { DocumentType, Environment } from '@monitor-sefaz/catalog';
export { averageLatency, isUp } from './availability.js';
export { isFailing, summarizeServices, type ServiceSummary } from './service-summary.js';
export { compareTechnicalNotes, technicalNoteSortKey } from './technical-notes.js';
export {
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  expandAllSeries,
  expandCompactHistory,
  type ExpandedHistoryPoint,
} from './compact-history-expand.js';
export {
  UPTIME_DAILY_TIME_ZONE,
  emptyUptimeDaily,
  monthlyUptime,
  uptimeDay,
  type MonthlyUptime,
} from './uptime-day.js';
export { emptyIncidentArchive } from './incident-archive-empty.js';
export { recordIncidentRound } from './incident-round.js';
export { STATUS_SOURCES, isKnownStatusSource } from './status-source.js';
export {
  SVRS_WINDOW,
  brasiliaDay,
  freshWindow,
  isWindowClear,
  nextSvrsWindow,
  outageSpan,
  upcomingOutages,
} from './maintenance-window.js';
export { isPortalFileLink, newsSortKey, newsYear } from './news-item.js';
export {
  NOTE_DATES_MAX_AGE_MS,
  latestNotes,
  noteKey,
  noteNumber,
  noteVersion,
} from './note-versions.js';
export { CLASS_TRIB_NEWS_PREFIX, CLASS_TRIB_PAGE_URL } from './class-trib-source.js';
export { MONTH_ABBREVIATIONS, MONTH_NAMES } from './months.js';
export {
  AGENDA_KIND_LABEL,
  agendaDocumentLabel,
  agendaNotes,
  compareAgendaEntries,
  exactRolloutDate,
  noteEntries,
  rolloutDate,
  rolloutDates,
  type AgendaEntry,
  type AgendaKind,
  type AgendaNote,
  type AgendaPart,
} from './agenda.js';
