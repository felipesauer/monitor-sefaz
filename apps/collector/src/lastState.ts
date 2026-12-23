import {
  serviceStateSchema,
  type HistoryFileDTO,
  type ServiceStateValue,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { isRecord, loadStateFile, type Warn } from './stateFile.js';

/**
 * O último estado conhecido de cada serviço (`last-state.json`), com que a coleta
 * compara a rodada atual para avisar as quedas e as voltas. Não sai só do
 * `history.json`: lá, o que é antigo vira o pior estado da hora, e um serviço que
 * caiu, voltou e ficou sem leitura parecia ainda fora do ar.
 *
 * `ERROR` ("sem dados") é falha de quem lê, não um estado do serviço, e não entra:
 * assim uma leitura perdida no meio de uma queda não esconde o aviso dela.
 */
export interface LastStateEntry {
  readonly state: Exclude<ServiceStateValue, 'ERROR'>;
  /** Quando foi lido (ISO 8601). */
  readonly at: string;
}

export interface LastStateFile {
  readonly v: 1;
  readonly services: Readonly<Record<string, LastStateEntry>>;
}

/** Depois disto sem leitura, o serviço volta como visto pela primeira vez, sem aviso. */
export const LAST_STATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

function toEntry(state: unknown, at: unknown): LastStateEntry | null {
  const parsed = serviceStateSchema.safeParse(state);
  if (!parsed.success || parsed.data === 'ERROR') return null;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  return { state: parsed.data, at };
}

/** O último ponto conhecido de cada série do histórico. */
export function lastStateFromHistory(history: HistoryFileDTO): LastStateFile {
  const services: Record<string, LastStateEntry> = {};
  for (const [id, points] of Object.entries(history.series)) {
    const last = [...points].reverse().find((p) => toEntry(p.state, p.timestamp) !== null);
    const entry = last && toEntry(last.state, last.timestamp);
    if (entry) services[id] = entry;
  }
  return { v: 1, services };
}

function readFile(path: string, warn?: Warn): LastStateFile {
  return loadStateFile<LastStateFile>(
    path,
    () => ({ v: 1, services: {} }),
    (raw, dropped) => {
      if (raw.v !== 1 || !isRecord(raw.services)) return null;
      const services: Record<string, LastStateEntry> = {};
      let invalid = 0;
      for (const [id, value] of Object.entries(raw.services)) {
        const entry = isRecord(value) ? toEntry(value.state, value.at) : null;
        if (entry) services[id] = entry;
        else invalid += 1;
      }
      dropped('serviço(s)', invalid);
      return { v: 1, services };
    },
    warn
  );
}

/**
 * O último estado conhecido antes desta rodada. O histórico entra onde tem leitura mais
 * nova que o arquivo: na primeira rodada, quando ele ainda não existe, e depois de
 * um período em que uma versão antiga da coleta rodou sem gravá-lo (um rollback), para
 * a comparação não ser com um estado de dias atrás.
 */
export function loadLastState(
  path: string,
  history: HistoryFileDTO,
  now: string,
  warn?: Warn
): LastStateFile {
  const cutoff = Date.parse(now) - LAST_STATE_RETENTION_MS;
  const services: Record<string, LastStateEntry> = {};
  for (const file of [readFile(path, warn), lastStateFromHistory(history)]) {
    for (const [id, entry] of Object.entries(file.services)) {
      const at = Date.parse(entry.at);
      const known = services[id];
      if (at >= cutoff && (!known || at > Date.parse(known.at))) services[id] = entry;
    }
  }
  return { v: 1, services };
}

/** O arquivo depois desta rodada; quem ficou sem leitura mantém o último estado. */
export function recordLastState(
  previous: LastStateFile,
  services: readonly Pick<ServiceStatusDTO, 'id' | 'state'>[],
  generatedAt: string
): LastStateFile {
  const next: Record<string, LastStateEntry> = { ...previous.services };
  for (const s of services) {
    const entry = toEntry(s.state, generatedAt);
    if (entry) next[s.id] = entry;
  }
  return { v: 1, services: next };
}
