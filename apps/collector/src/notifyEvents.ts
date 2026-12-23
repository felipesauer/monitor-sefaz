import {
  DocumentType,
  type NotificationEventDTO,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { detectTransitions } from '@monitor-sefaz/notifier';
import type { LastStateFile } from './lastState.js';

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
 * As transições de estado desta coleta (queda, volta, contingência). Um serviço sem
 * dados nesta rodada (`ERROR`) não gera nada: o último estado conhecido dele continua
 * guardado, e a queda ou a volta é avisada quando houver leitura.
 */
export function buildTransitionEvents(
  last: LastStateFile,
  services: readonly ServiceStatusDTO[],
  occurredAt: string
): NotificationEventDTO[] {
  return detectTransitions(previousFromLastState(last), services, occurredAt);
}
