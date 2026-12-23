import type { HistoryPointDTO } from '@monitor-sefaz/contracts';

/** Quantos intervalos normais sem leitura viram "sem dados": uma ou duas rodadas perdidas, não. */
const GAP_FACTOR = 3;
/** Piso do limite, para um cron de minuto em minuto não picotar o histórico. */
export const MIN_READING_GAP_MS = 15 * 60_000;

/**
 * O maior intervalo entre duas leituras em que a primeira ainda vale; acima dele, ninguém
 * mediu nada (o servidor estava desligado, por exemplo). O intervalo normal é a mediana do
 * serviço com mais leituras, e não o `CRON_EXPRESSION`: um cron de horário comercial tem
 * dois intervalos, e o da noite é um buraco como qualquer outro.
 */
export function maxReadingGap(
  series: Readonly<Record<string, readonly HistoryPointDTO[]>>
): number {
  let longest: readonly HistoryPointDTO[] = [];
  for (const points of Object.values(series)) {
    if (points.length > longest.length) longest = points;
  }
  const times = longest.map((p) => Date.parse(p.timestamp));
  const intervals = times.slice(1).map((t, i) => t - times[i]!);
  intervals.sort((a, b) => a - b);
  // Com número par, o menor dos dois do meio: com só duas medidas, a maior pode ser o buraco.
  const usual = intervals[Math.floor((intervals.length - 1) / 2)] ?? 0;
  return Math.max(MIN_READING_GAP_MS, usual * GAP_FACTOR);
}
