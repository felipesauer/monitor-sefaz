import {
  DocumentType,
  type NotificationEventDTO,
  type ServiceStatusDTO,
  type SourceHealthDTO,
} from '@monitor-sefaz/contracts';
import { detectTransitions } from '@monitor-sefaz/notifier';
import type { LastStateFile } from './lastState.js';
import { KNOWN_UNREACHABLE_SOURCES } from './driftCheck.js';

type PreviousService = Pick<
  ServiceStatusDTO,
  'id' | 'uf' | 'document' | 'state' | 'cStat' | 'source'
>;

/**
 * O "estado anterior" de cada serviço, do `last-state.json`: é assim que o caminho
 * sem servidor (GitHub Actions) obtém o `prev` que o Scheduler mantém em memória.
 */
export function previousFromLastState(last: LastStateFile): PreviousService[] {
  return Object.entries(last.services).flatMap(([id, { state }]) => {
    // id é "Document:UF" (ex.: "NFe:SP"); document precisa casar o enum.
    const [doc, uf] = id.split(':');
    if (!doc || !uf || !(doc in DocumentType)) return [];
    const document = DocumentType[doc as keyof typeof DocumentType];
    return [{ id, uf, document, state, cStat: null }];
  });
}

/**
 * Eventos SOURCE_DEGRADED para as fontes OFICIAIS que vieram degradadas nesta
 * coleta (drift do portal). Fontes com indisponibilidade estrutural conhecida
 * (`KNOWN_UNREACHABLE_SOURCES`: ex.: a Receita, bloqueada nos IPs do Actions)
 * são ignoradas: degradam sempre por infra, não por drift, e alertar a cada
 * coleta seria ruído que mascararia um drift real. Emite por-coleta enquanto a
 * fonte seguir degradada; o filtro NOTIFY_EVENTS controla o resto.
 */
export function sourceDegradedEvents(
  sources: SourceHealthDTO[] | undefined,
  occurredAt: string
): NotificationEventDTO[] {
  if (!sources) return [];
  return sources
    .filter((s) => s.official && s.degraded && !KNOWN_UNREACHABLE_SOURCES.has(s.source))
    .map((s) => ({
      type: 'SOURCE_DEGRADED' as const,
      source: s.source,
      occurredAt,
      payload: { coverage: s.coverage, collected: s.collected, expected: s.expected },
    }));
}

/**
 * Monta todos os eventos de notificação de uma coleta: transições de estado
 * (serviço/contingência) + fontes oficiais degradadas. Um serviço sem dados nesta
 * rodada (`ERROR`) não gera nada: o último estado conhecido dele continua guardado, e
 * a queda ou a volta é avisada quando houver leitura.
 */
export function buildNotificationEvents(
  last: LastStateFile,
  services: ServiceStatusDTO[],
  sources: SourceHealthDTO[] | undefined,
  occurredAt: string
): NotificationEventDTO[] {
  const transitions = detectTransitions(
    previousFromLastState(last),
    services.filter((s) => s.state !== 'ERROR'),
    occurredAt
  );
  return [...transitions, ...sourceDegradedEvents(sources, occurredAt)];
}
