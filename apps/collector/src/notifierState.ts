import { existsSync, readFileSync } from 'node:fs';
import { notifierStateSchema, type NotifierStateDTO } from '@monitor-sefaz/contracts';
import type { SourceAlerts } from './sourceAlerts.js';
import { isRecord } from './stateFile.js';

/** O `notifier-state.json`: o estado do contrato e o que só a coleta usa. */
export interface CollectorNotifierState extends NotifierStateDTO {
  /** Último SOURCE_DEGRADED entregue de cada fonte, para não repetir a cada coleta. */
  readonly sourceDegradedAlertedAt?: SourceAlerts;
}

/** Lê o estado da coleta anterior; ausente ou ilegível, nada foi avisado ainda. */
export function loadNotifierState(path: string): CollectorNotifierState {
  if (!existsSync(path)) return { lastDigestDate: null };
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const state = notifierStateSchema.parse(raw);
    const alerts = isRecord(raw) ? raw.sourceDegradedAlertedAt : undefined;
    if (!isRecord(alerts)) return state;
    return {
      ...state,
      sourceDegradedAlertedAt: Object.fromEntries(
        Object.entries(alerts).filter((entry): entry is [string, string] => {
          return typeof entry[1] === 'string';
        })
      ),
    };
  } catch {
    return { lastDigestDate: null };
  }
}
