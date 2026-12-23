import { z } from 'zod';

/**
 * A tabela oficial de CST e cClassTrib do IBS e da CBS (`cclasstrib.json`), lida uma vez
 * por dia na página pública do SVRS. O arquivo guarda a última leitura, só com o que é
 * comparado, e o histórico do que entrou, saiu e mudou entre uma leitura e outra. Vale a
 * tabela oficial: isto é uma leitura automática dela.
 */

/** A página oficial da tabela, sem login. */
export const CLASS_TRIB_PAGE_URL =
  'https://dfe-portal.svrs.rs.gov.br/DFE/TabelaClassificacaoTributaria';

/** Começo do `id` das publicações do `news.json` que vêm desta tabela, uma por leitura. */
export const CLASS_TRIB_NEWS_PREFIX = 'cclasstrib|';

/**
 * Uma linha da tabela: um CST (`code` de 3 dígitos) ou um cClassTrib (6 dígitos). Um campo
 * ausente é uma coluna que a página não tinha naquela leitura; `null` é um campo vazio.
 */
export const classTribRowSchema = z.object({
  code: z.string(),
  name: z.string(),
  shortName: z.string().nullable().optional(),
  /** Início e fim da vigência (`AAAA-MM-DD`). */
  validFrom: z.string().nullable().optional(),
  validTo: z.string().nullable().optional(),
  /** Redução de alíquota, em porcentagem (60 é 60%). */
  ibsReduction: z.number().nullable().optional(),
  cbsReduction: z.number().nullable().optional(),
  /** Os tipos numerados da página: alíquota, receita bruta do Simples e doação. */
  rateType: z.number().nullable().optional(),
  simplesRevenueType: z.number().nullable().optional(),
  donationType: z.number().nullable().optional(),
  /** O anexo com a lista de NCM/NBS: número, quantos itens e um resumo (hash) deles. */
  annex: z.number().nullable().optional(),
  annexItems: z.number().int().nonnegative().optional(),
  annexHash: z.string().optional(),
  /** As colunas `Ind*` ligadas, documentos aceitos inclusive (`IndNfe`, `IndTribRegular`). */
  indicators: z.array(z.string()),
});
export type ClassTribRowDTO = z.infer<typeof classTribRowSchema>;

const codeSchema = z.object({ code: z.string(), name: z.string() });

/** O que uma leitura achou de diferente da anterior. */
export const classTribChangeSchema = z.object({
  /** Quando a leitura foi feita (ISO 8601); a mudança saiu em algum momento antes dela. */
  readAt: z.string(),
  added: z.array(codeSchema),
  removed: z.array(codeSchema),
  /** `what` diz, em português, cada campo que mudou: "redução do IBS: 100% (antes, 60%)". */
  changed: z.array(codeSchema.extend({ what: z.array(z.string()) })),
  /** Documentos do monitor aceitos pelos códigos da lista ("NFe", "CTe"). */
  documents: z.array(z.string()),
});
export type ClassTribChangeDTO = z.infer<typeof classTribChangeSchema>;

export const classTribFileSchema = z.object({
  v: z.literal(1),
  /** A primeira leitura, o ponto de partida do histórico; `null` enquanto não houve uma. */
  since: z.string().nullable(),
  /** A última leitura que deu certo; `null` enquanto não houve uma. */
  readAt: z.string().nullable(),
  /** A última tentativa e quantas falharam seguidas até ela (0 depois de uma que deu certo). */
  attemptedAt: z.string().nullable(),
  failures: z.number().int().nonnegative(),
  /** As colunas `Ind*` que a última leitura tinha, dos CSTs e dos cClassTrib. */
  columns: z.object({ cst: z.array(z.string()), classTrib: z.array(z.string()) }),
  rows: z.array(classTribRowSchema),
  /** Da leitura mais nova para a mais antiga. */
  changes: z.array(classTribChangeSchema),
});
export type ClassTribFileDTO = z.infer<typeof classTribFileSchema>;
