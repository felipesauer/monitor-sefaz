import {
  emptyUptimeDaily,
  pruneUptimeDaily,
  recordUptimeRound,
  seedUptimeFromHistory,
  uptimeCounterSchema,
  uptimeDay,
  type HistoryFileDTO,
  type ServiceStatusDTO,
  type UptimeCounter,
  type UptimeDailyDTO,
} from '@monitor-sefaz/contracts';
import { stringOr, isRecord, loadStateFile, type Warn } from './stateFile.js';

/**
 * Lê o uptime-daily.json da coleta anterior, sem os contadores que não validam;
 * ausente ou ilegível, começa vazio.
 */
export function loadUptimeDaily(path: string, warn?: Warn): UptimeDailyDTO {
  return loadStateFile(
    path,
    emptyUptimeDaily,
    (raw, dropped) => {
      if (raw.v !== 1 || !isRecord(raw.days)) return null;
      const days: Record<string, Record<string, UptimeCounter>> = {};
      let invalid = 0;
      for (const [day, counters] of Object.entries(raw.days)) {
        if (!isRecord(counters)) {
          invalid += 1;
          continue;
        }
        const kept: Record<string, UptimeCounter> = {};
        for (const [id, value] of Object.entries(counters)) {
          const parsed = uptimeCounterSchema.safeParse(value);
          if (parsed.success) kept[id] = parsed.data;
          else invalid += 1;
        }
        days[day] = kept;
      }
      dropped('contador(es)', invalid);
      return { v: 1, updatedAt: stringOr(raw.updatedAt, emptyUptimeDaily().updatedAt), days };
    },
    warn
  );
}

/**
 * O uptime-daily.json desta coleta: os dias que faltam antes de hoje vêm do
 * history.json (só na primeira vez, ou depois de perder o arquivo), a rodada
 * atual soma no dia de hoje e os dias além da retenção saem.
 */
export function updateUptimeDaily(
  previous: UptimeDailyDTO,
  history: HistoryFileDTO,
  services: readonly Pick<ServiceStatusDTO, 'id' | 'state'>[],
  generatedAt: string
): UptimeDailyDTO {
  const today = uptimeDay(generatedAt);
  const seeded = seedUptimeFromHistory(previous, history, today);
  return pruneUptimeDaily(recordUptimeRound(seeded, services, generatedAt), today);
}
