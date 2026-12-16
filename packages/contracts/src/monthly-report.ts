import { z } from 'zod';
import { serviceStateSchema } from './schemas.js';

/**
 * Relatórios mensais (`monthly-reports.json`): um retrato fixo de cada mês
 * fechado, gravado pela coleta no primeiro dia do mês seguinte e nunca mais
 * recalculado. O `uptime-daily.json` só guarda uns 6 meses e o `incidents.json`
 * 90 dias; o relatório guarda o resumo do mês para sempre, e é o que sustenta a
 * página fixa de cada mês (`/relatorios/AAAA-MM/`).
 *
 * Os meses seguem o horário de Brasília, como o resto do site.
 */

/** Leituras no ar e leituras no total: a disponibilidade é `up / total`. */
export const uptimeCountSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
]);
export type UptimeCountDTO = z.infer<typeof uptimeCountSchema>;

export const monthlyReportUfSchema = z.object({
  uf: z.string(),
  /** Todas as leituras da UF no mês, somando os documentos. */
  uptime: uptimeCountSchema,
  /** Por documento (`NFE`, `CTE`…), só os que tiveram leitura na UF. */
  documents: z.record(z.string(), uptimeCountSchema),
  /** Ocorrências que começaram no mês e atingiram a UF. */
  incidents: z.number().int().nonnegative(),
});
export type MonthlyReportUfDTO = z.infer<typeof monthlyReportUfSchema>;

/** Uma ocorrência: um autorizador fora do ar ou instável num documento. */
export const monthlyReportIncidentSchema = z.object({
  document: z.string(),
  authorizer: z.string(),
  ufs: z.array(z.string()),
  state: serviceStateSchema,
  start: z.string(),
  /** Quando voltou; null se ainda não tinha voltado quando o mês fechou. */
  end: z.string().nullable(),
});
export type MonthlyReportIncidentDTO = z.infer<typeof monthlyReportIncidentSchema>;

export const monthlyReportSchema = z.object({
  /** `AAAA-MM`. */
  month: z.string().regex(/^\d{4}-\d{2}$/),
  /** Quando o relatório foi gravado (ISO 8601). */
  generatedAt: z.string(),
  /** Primeiro e último dia do mês com leitura (`AAAA-MM-DD`). */
  firstDay: z.string(),
  lastDay: z.string(),
  /** Dias do mês com alguma leitura. */
  days: z.number().int().nonnegative(),
  /** Todas as leituras do mês. */
  uptime: uptimeCountSchema,
  /** Por documento, somando as UFs. */
  documents: z.record(z.string(), uptimeCountSchema),
  /** Uma linha por UF, da mais disponível para a menos. */
  ufs: z.array(monthlyReportUfSchema),
  /** Ocorrências que começaram no mês. */
  incidentCount: z.number().int().nonnegative(),
  /** As mais longas, até 10, da mais longa para a mais curta. */
  longestIncidents: z.array(monthlyReportIncidentSchema),
  /**
   * Desde quando o arquivo de ocorrências cobria o mês, quando começou depois
   * do primeiro dia; null quando cobria o mês inteiro.
   */
  incidentsSince: z.string().nullable(),
});
export type MonthlyReportDTO = z.infer<typeof monthlyReportSchema>;

export const monthlyReportsFileSchema = z.object({
  v: z.literal(1),
  /** Do mês mais antigo para o mais recente. */
  months: z.array(monthlyReportSchema),
});
export type MonthlyReportsFileDTO = z.infer<typeof monthlyReportsFileSchema>;
