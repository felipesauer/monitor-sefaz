import { existsSync, readFileSync } from 'node:fs';
import {
  emptyUptimeDaily,
  pruneUptimeDaily,
  recordUptimeRound,
  seedUptimeFromHistory,
  uptimeDailySchema,
  uptimeDay,
  type HistoryFileDTO,
  type ServiceStatusDTO,
  type UptimeDailyDTO,
} from '@monitor-sefaz/contracts';

/** Lê o uptime-daily.json da coleta anterior; ausente ou ilegível, começa vazio. */
export function loadUptimeDaily(path: string): UptimeDailyDTO {
  if (!existsSync(path)) return emptyUptimeDaily();
  try {
    return uptimeDailySchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return emptyUptimeDaily();
  }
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
