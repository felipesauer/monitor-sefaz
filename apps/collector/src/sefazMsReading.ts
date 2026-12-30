import { readFileSync, writeFileSync } from 'node:fs';
import {
  ServiceState,
  type SefazMsReadingStore,
  type SefazMsServiceStatus,
} from '@monitor-sefaz/core';

const STATES: readonly unknown[] = Object.values(ServiceState);

function isStatus(value: unknown): value is SefazMsServiceStatus {
  const status = value as Partial<SefazMsServiceStatus> | null;
  return (
    typeof status?.document === 'string' &&
    typeof status.checkedAt === 'string' &&
    (status.state === null || STATES.includes(status.state))
  );
}

/**
 * A última leitura da página da SEFAZ-MS num arquivo da pasta de dados, que viaja entre as
 * coletas pelo cache do Actions. Arquivo ausente ou inválido é não ter leitura anterior.
 */
export function fileReadingStore(path: string): SefazMsReadingStore {
  return {
    load(): SefazMsServiceStatus[] {
      try {
        const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
        return Array.isArray(raw) ? raw.filter(isStatus) : [];
      } catch {
        return [];
      }
    },
    save: (statuses) => writeFileSync(path, JSON.stringify(statuses)),
  };
}
