import { uptimeDay, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import {
  NFSE_APIS,
  nfseIncidents,
  type NfseApi,
  type NfseSample,
  type NfseWindowFile,
} from '@monitor-sefaz/core';

/**
 * A NFS-e Nacional por dia (`nfse-daily.json`), para o relatório mensal: a
 * janela da NFS-e (`nfse-window.json`) só guarda 7 dias, e isto guarda, por API
 * de produção e por dia, as leituras no ar, as leituras no total e as quedas
 * que começaram no dia. Os dias seguem o horário de Brasília.
 */
export interface NfseDailyFile {
  v: 1;
  /** Instante da última rodada incorporada. */
  updatedAt: string;
  /** `{ "2026-12-15": { "sefin": [287, 288, 0] } }`. */
  days: Record<string, Record<string, [up: number, total: number, downs: number]>>;
}

/** Dias guardados: os mesmos 200 do uptime-daily.json, com folga para o mês fechar. */
export const NFSE_DAILY_RETENTION_DAYS = 200;

export function emptyNfseDaily(): NfseDailyFile {
  return { v: 1, updatedAt: '', days: {} };
}

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

/** Lê o arquivo da coleta anterior; o que não fizer sentido fica de fora. */
export function parseNfseDaily(raw: unknown): NfseDailyFile {
  if (!raw || typeof raw !== 'object') return emptyNfseDaily();
  const file = raw as Partial<NfseDailyFile>;
  if (file.v !== 1 || !file.days || typeof file.days !== 'object') return emptyNfseDaily();
  const days: NfseDailyFile['days'] = {};
  for (const [day, apis] of Object.entries(file.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !apis || typeof apis !== 'object') continue;
    const kept: NfseDailyFile['days'][string] = {};
    for (const [id, c] of Object.entries(apis)) {
      if (Array.isArray(c) && c.length === 3 && c.every(isCount) && c[0] <= c[1]) {
        kept[id] = [c[0], c[1], c[2]];
      }
    }
    if (Object.keys(kept).length) days[day] = kept;
  }
  return { v: 1, updatedAt: typeof file.updatedAt === 'string' ? file.updatedAt : '', days };
}

/**
 * Soma a rodada ao dia dela: só as APIs de produção (as de testes não contam
 * para o relatório). Lenta conta como no ar, como nas 24 h e nos 7 dias da
 * página da NFS-e, e a API sem leitura na rodada não conta. Cada aviso de queda (NFSE_DOWN) da rodada soma uma queda ao
 * dia em que a queda começou. Tira os dias além da retenção.
 */
export function recordNfseDaily(
  daily: NfseDailyFile,
  samples: readonly Pick<NfseSample, 'id' | 'status' | 'unread'>[],
  events: readonly NotificationEventDTO[],
  at: string,
  apis: readonly NfseApi[] = NFSE_APIS,
  keepDays = NFSE_DAILY_RETENTION_DAYS
): NfseDailyFile {
  const production = new Set(apis.filter((a) => a.environment === 'producao').map((a) => a.id));
  const today = uptimeDay(at);
  const days: NfseDailyFile['days'] = {};
  for (const [day, apis] of Object.entries(daily.days)) {
    days[day] = Object.fromEntries(
      Object.entries(apis).map(([id, c]) => [id, [...c] as [number, number, number]])
    );
  }
  const counter = (day: string, id: string): [number, number, number] =>
    ((days[day] ??= {})[id] ??= [0, 0, 0]);
  for (const s of samples) {
    if (s.unread || !production.has(s.id)) continue;
    const c = counter(today, s.id);
    c[0] += s.status === 'offline' ? 0 : 1;
    c[1] += 1;
  }
  for (const e of events) {
    if (e.type !== 'NFSE_DOWN') continue;
    const id = String(e.payload?.api ?? '');
    if (!production.has(id)) continue;
    const since = typeof e.payload?.since === 'string' ? e.payload.since : at;
    counter(uptimeDay(Number.isFinite(Date.parse(since)) ? since : at), id)[2] += 1;
  }
  const cutoff = uptimeDay(Date.parse(`${today}T12:00:00Z`) - keepDays * 86_400_000);
  for (const day of Object.keys(days)) if (day <= cutoff) delete days[day];
  return { v: 1, updatedAt: at, days };
}

/**
 * Preenche, a partir da janela de 7 dias, os dias que o arquivo ainda não tem:
 * assim o primeiro relatório não começa só no dia em que o arquivo nasceu. Com
 * o arquivo vazio, entra também o dia de hoje (as rodadas de antes desta); um
 * dia já contado nunca é sobrescrito.
 */
export function seedNfseDaily(
  daily: NfseDailyFile,
  window: NfseWindowFile,
  today: string,
  apis: readonly NfseApi[] = NFSE_APIS
): NfseDailyFile {
  const production = apis.filter((a) => a.environment === 'producao').map((a) => a.id);
  const seeded: NfseDailyFile['days'] = {};
  const empty = Object.keys(daily.days).length === 0;
  const open = (day: string) => (empty ? day <= today : day < today) && !daily.days[day];
  for (const r of window.rounds) {
    const day = uptimeDay(r.at);
    if (!open(day)) continue;
    for (const id of production) {
      const code = r.s[id];
      if (!code) continue;
      const c = ((seeded[day] ??= {})[id] ??= [0, 0, 0]);
      c[0] += code === 'x' ? 0 : 1;
      c[1] += 1;
    }
  }
  for (const incident of nfseIncidents(window, apis)) {
    const day = uptimeDay(incident.start);
    const c = seeded[day]?.[incident.id];
    if (c) c[2] += 1;
  }
  return { ...daily, days: { ...seeded, ...daily.days } };
}
