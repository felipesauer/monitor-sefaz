import { z } from 'zod';
import { documentTypeSchema } from './schemas.js';

/**
 * Notícias do mundo SEFAZ: o feed que a coleta do Actions monta a partir das
 * publicações oficiais (Notas Técnicas, Informes Técnicos, Ajustes SINIEF e as
 * notícias da Receita sobre documentos fiscais) e publica como `news.json`.
 * O site só lê o arquivo; nada aqui é buscado no navegador nem no Worker.
 */

/** Tipo da publicação, para o filtro da aba de notícias. */
export const newsCategorySchema = z.enum([
  'technical-note',
  'technical-report',
  'legislation',
  'news',
]);
export type NewsCategory = z.infer<typeof newsCategorySchema>;

/**
 * Uma linha da tabela "Histórico de atualizações" de uma Nota Técnica, com as
 * datas como a NT as escreve: "14/12/2026", "03/2027", "Implantada" ou
 * "Implementação futura".
 */
export const rolloutRowSchema = z.object({
  version: z.string(),
  /** O que entra nesta data, quando a mesma versão tem mais de uma. */
  scope: z.string().nullable(),
  homologation: z.string().nullable(),
  production: z.string().nullable(),
});
export type RolloutRowDTO = z.infer<typeof rolloutRowSchema>;

/**
 * O que uma Nota Técnica mexe, para quem integra: `event` cria ou muda um evento,
 * `layout` muda campos do XML, `validation` traz regras que rejeitam o documento e
 * `tax` trata de imposto ou valor.
 */
export const noteImpactSchema = z.enum(['event', 'layout', 'validation', 'tax']);
export type NoteImpact = z.infer<typeof noteImpactSchema>;

/** O conteúdo de uma Nota Técnica, com as palavras dela. */
export const noteContentSchema = z.object({
  impact: z.array(noteImpactSchema),
  /** As mudanças da tabela "Histórico de atualizações", as mais novas por último. */
  changes: z.array(z.string()),
  events: z.array(z.object({ code: z.string(), name: z.string() })),
  /** As rejeições citadas. Uma NT repete regras que já valiam: citada não é nova. */
  rules: z.array(z.object({ cStat: z.string(), message: z.string() })),
});
export type NoteContentDTO = z.infer<typeof noteContentSchema>;

/** Uma data de obrigatoriedade fixada por um ato: o que passa a valer e quando (`AAAA-MM-DD`). */
export const deadlineSchema = z.object({ what: z.string(), date: z.string() });
export type DeadlineDTO = z.infer<typeof deadlineSchema>;

/** Uma Nota Técnica citada por um aviso: "CTe NT 2026.004" → `{ document: 'CTe', number: '2026.004' }`. */
export const citedNoteSchema = z.object({ document: documentTypeSchema, number: z.string() });
export type CitedNoteDTO = z.infer<typeof citedNoteSchema>;

/** Uma publicação no feed. */
export const newsItemSchema = z.object({
  /** Chave estável da publicação (link normalizado, ou fonte + título). */
  id: z.string(),
  title: z.string(),
  link: z.string().nullable(),
  /** Rótulo da fonte para exibição: "Portal da NF-e", "Receita Federal"… */
  source: z.string(),
  category: newsCategorySchema,
  /** Documentos de que a publicação trata, quando dá para dizer pelo título. */
  documents: z.array(documentTypeSchema),
  /** Data de publicação (`AAAA-MM-DD`) que a fonte informa; `null` quando não informa. */
  publishedAt: z.string().nullable(),
  /** ISO 8601, quando a coleta viu a publicação pela primeira vez. */
  firstSeenAt: z.string(),
  /**
   * Nome do arquivo em `data/pdf/` com uma cópia do PDF, quando a coleta guardou
   * uma (ver `PDF_COPY_HOSTS`). O site abre a cópia no visualizador; o link
   * original continua sendo o de baixar.
   */
  pdfCopy: z
    .string()
    .regex(/^[a-z0-9-]{1,64}\.pdf$/)
    .optional(),
  /** Começo do texto da publicação, quando a fonte o traz na lista. */
  summary: z.string().optional(),
  /** Trata da reforma tributária do consumo (ver `isTaxReform`). */
  taxReform: z.boolean().optional(),
  /**
   * O cronograma de implantação lido do PDF da NT. Vazio quando o PDF foi lido e
   * não tem a tabela; ausente enquanto não foi lido.
   */
  rollout: z.array(rolloutRowSchema).optional(),
  /** ISO 8601, quando a tabela de datas foi lida do PDF. Ausente no que foi lido antes de o campo existir. */
  rolloutReadAt: z.string().optional(),
  /**
   * As Notas Técnicas cujas datas este aviso do portal muda ou confirma. O portal adia uma
   * NT por aviso, sem republicar o PDF: a data da tabela dela pode não valer mais.
   */
  dateNotice: z.array(citedNoteSchema).optional(),
  /**
   * O conteúdo lido do mesmo PDF, só nas publicações do BP-e e nos atos: nos outros
   * documentos ficam só as datas (`rollout`), para o arquivo não inchar.
   */
  note: noteContentSchema.optional(),
  /** As datas de obrigatoriedade do BP-e, quando a publicação é um ato que as fixa. */
  deadlines: z.array(deadlineSchema).optional(),
  /**
   * Quantas vezes a leitura do PDF falhou (download, formato ou arquivo que não é
   * PDF). Depois de `MAX_NOTE_ATTEMPTS`, a coleta desiste dele, para um link
   * quebrado não ocupar a fila para sempre. Some quando a leitura dá certo.
   */
  noteAttempts: z.number().int().nonnegative().optional(),
});
export type NewsItemDTO = z.infer<typeof newsItemSchema>;

/**
 * Se um texto trata da reforma tributária do consumo. "RTC" é a sigla que os
 * portais usam no título das Notas Técnicas dela.
 */
export function isTaxReform(text: string): boolean {
  // As siglas só em maiúsculas: "ibs" ou "rtc" num endereço não são o imposto.
  return (
    /(?:^|[^A-Za-z])(?:IBS|CBS|RTC|CGIBS)(?![A-Za-z])/.test(text) ||
    /reforma tribut[áa]ria|split payment/i.test(text)
  );
}

/** O arquivo `news.json`: o feed já ordenado, da publicação mais recente à mais antiga. */
export const newsFileSchema = z.object({
  updatedAt: z.string(),
  items: z.array(newsItemSchema),
});
export type NewsFileDTO = z.infer<typeof newsFileSchema>;

/**
 * Quantas publicações o `news.json` guarda; as mais antigas saem primeiro. Eram
 * 150: com os avisos, as notícias e os atos do BP-e, o limite passou a expulsar
 * dezenas de NTs de 2025 dos outros documentos.
 */
export const NEWS_MAX_ITEMS = 200;

// As funções sem o Zod ficam em news-item.ts, para o site importar sem levar a biblioteca junto.
export {
  actYear,
  newsSortKey,
  newsYear,
  compareNewsItems,
  PORTAL_FILE_HOSTS,
  PDF_COPY_HOSTS,
  wantsPdfCopy,
  isPortalFileLink,
} from './news-item.js';
