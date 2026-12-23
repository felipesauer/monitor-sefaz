import { z } from 'zod';
import { documentTypeSchema } from './schemas.js';

/**
 * As paradas programadas que o Portal DF-e do SVRS anuncia: o `maintenance.json`,
 * montado pela coleta a partir das páginas de avisos de cada documento e do quadro
 * "Janela de Manutenção" delas.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** O aviso de onde a informação saiu. */
const noticeFields = {
  title: z.string(),
  link: z.string().nullable(),
  /** Quem publicou, como o portal escreve: "SVRS", "SEFAZ RS"… */
  agency: z.string().nullable(),
  documents: z.array(documentTypeSchema),
  /** Data de publicação (`AAAA-MM-DD`). */
  publishedAt: day,
};

/**
 * Um aviso que fala de parada ou manutenção, mas de que a coleta não tirou uma data
 * com segurança. Mostre o título com o link, sem afirmar quando é.
 */
export const maintenanceNoticeSchema = z.object(noticeFields);
export type MaintenanceNoticeDTO = z.infer<typeof maintenanceNoticeSchema>;

/** Uma parada anunciada com data. Um aviso com quatro datas vira quatro paradas. */
export const plannedOutageSchema = z.object({
  /** Chave estável: o número do aviso no portal e o dia da parada. */
  id: z.string(),
  ...noticeFields,
  /** O começo do texto do aviso, com as palavras dele. */
  text: z.string(),
  /** O dia da parada em Brasília (`AAAA-MM-DD`). */
  date: day,
  /** Início (ISO 8601); `null` quando o aviso não traz um horário claro. */
  start: z.string().nullable(),
  /** Fim previsto (ISO 8601); `null` quando o aviso não o diz. */
  end: z.string().nullable(),
});
export type PlannedOutageDTO = z.infer<typeof plannedOutageSchema>;

/**
 * O que o quadro "Janela de Manutenção" do portal diz de um domingo.
 *
 * - `clear`: a frase conhecida de que não há manutenção prevista.
 * - `notice`: qualquer outro texto. O monitor não o interpreta: mostre `text`.
 */
export const sundayWindowSchema = z.object({
  status: z.enum(['clear', 'notice']),
  /** O texto do portal como veio, cortado se for longo. */
  text: z.string(),
  /** O domingo de que o quadro fala (`AAAA-MM-DD`, em Brasília). */
  sunday: day,
  /** Quando o quadro foi lido (ISO 8601). Só vale recente: veja `isWindowClear`. */
  readAt: z.string(),
});
export type SundayWindowDTO = z.infer<typeof sundayWindowSchema>;

export const maintenanceFileSchema = z.object({
  /** A última vez em que alguma página do portal respondeu (ISO 8601). */
  updatedAt: z.string(),
  /** `null` enquanto o quadro não foi lido. */
  window: sundayWindowSchema.nullable(),
  /** Da mais próxima para a mais distante. */
  outages: z.array(plannedOutageSchema),
  /** Do mais novo para o mais velho. */
  notices: z.array(maintenanceNoticeSchema),
});
export type MaintenanceFileDTO = z.infer<typeof maintenanceFileSchema>;
