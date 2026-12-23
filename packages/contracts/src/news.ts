import { z } from 'zod';
import { documentTypeSchema } from './schemas.js';
import { technicalNoteSortKey } from './technical-notes.js';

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

/**
 * Ano de um ato numerado como "número/ano": "Ajuste SINIEF 01/20" → 2020,
 * "Convênio ICMS 12/2019" → 2019. Sem esse número no título, o ano no caminho
 * do link ("/ajustes/2020/…"). Sem nenhum dos dois, `null`.
 */
export function actYear(item: { title: string; link?: string | null }): number | null {
  const fromTitle = /(?<![\d/])\d{1,3}\/(\d{4}|\d{2})\b(?!\/)/.exec(item.title)?.[1];
  if (fromTitle) {
    const n = Number(fromTitle);
    return fromTitle.length === 4 ? n : n >= 70 ? 1900 + n : 2000 + n;
  }
  const fromLink = item.link ? /\/((?:19|20)\d{2})\//.exec(item.link)?.[1] : undefined;
  return fromLink ? Number(fromLink) : null;
}

/**
 * Chave para ordenar o feed (ordem decrescente de string). A data de
 * publicação; sem ela, o ano do número da NT ("Nota Técnica 2018.001" → 2018);
 * sem ele, o ano do ato ("Ajuste SINIEF 01/20" → até o fim de 2020, ou o dia
 * em que a coleta o viu, se for antes); e só sem nada disso, o dia em que a
 * coleta viu a publicação. Sem o ano, um ato antigo visto pela primeira vez
 * hoje iria para o topo do feed como se fosse novo.
 */
export function newsSortKey(
  item: Pick<NewsItemDTO, 'title' | 'publishedAt' | 'firstSeenAt'> & { link?: string | null }
): string {
  const key = technicalNoteSortKey(item);
  if (item.publishedAt || key !== item.firstSeenAt.slice(0, 10)) return key;
  const year = actYear(item);
  if (year === null) return key;
  const endOfYear = `${year}-12-31`;
  return endOfYear < key ? endOfYear : key;
}

/**
 * Se a publicação tem uma data que dá para mostrar: a de publicação, ou ao
 * menos o ano (do número da NT ou do ato). Sem isso, só sabemos quando a coleta
 * a viu, o que não diz se ela é nova.
 */
export function newsYear(
  item: Pick<NewsItemDTO, 'title' | 'publishedAt'> & { link?: string | null }
): number | null {
  if (item.publishedAt) return Number(item.publishedAt.slice(0, 4));
  const nt = /\b((?:19|20)\d{2})\.\d{3}\b/.exec(item.title)?.[1];
  return nt ? Number(nt) : actYear(item);
}

/** Compara duas publicações para `sort`: a mais recente primeiro. */
export function compareNewsItems(
  a: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt' | 'title'> & { link?: string | null },
  b: Pick<NewsItemDTO, 'publishedAt' | 'firstSeenAt' | 'title'> & { link?: string | null }
): number {
  return newsSortKey(b).localeCompare(newsSortKey(a)) || a.title.localeCompare(b.title, 'pt-BR');
}

/**
 * Portais de onde vêm os arquivos das Notas Técnicas e Informes. O Worker só
 * repassa PDFs desses endereços (`GET /pdf`), e o site só oferece o
 * visualizador para links deles.
 */
export const PORTAL_FILE_HOSTS: readonly string[] = [
  'www.nfe.fazenda.gov.br',
  'www.cte.fazenda.gov.br',
  'dfe-portal.svrs.rs.gov.br',
];

/**
 * Portais cujos PDFs a coleta copia para o Pages (`data/pdf/`). O Worker não
 * alcança o Portal da NF-e: o certificado dele vem de uma raiz (ISRG Root YR)
 * que o `fetch` do Cloudflare ainda não reconhece, e lá não dá para acrescentar
 * uma. A coleta, em Node, confia nessa raiz e guarda os arquivos.
 */
export const PDF_COPY_HOSTS: readonly string[] = ['www.nfe.fazenda.gov.br'];

/** Host de um link http(s), em minúsculas, sem depender de `URL`. */
function linkHost(link: string | null | undefined): string | null {
  const match = link ? /^https?:\/\/([^/?#:@]+)/i.exec(link) : null;
  return match ? match[1]!.toLowerCase() : null;
}

/** Se a coleta guarda uma cópia do PDF deste link (arquivo de um dos `PDF_COPY_HOSTS`). */
export function wantsPdfCopy(link: string | null | undefined): boolean {
  const host = linkHost(link);
  return host !== null && PDF_COPY_HOSTS.includes(host) && isPortalFileLink(link);
}

/**
 * Se o link é um arquivo de um dos portais (o "exibirArquivo" do Portal da
 * NF-e e do CT-e, o download do Portal DF-e do SVRS, ou um `.pdf`), e não uma
 * página. São esses que abrem no visualizador.
 */
export function isPortalFileLink(link: string | null | undefined): boolean {
  // Sem `URL`: o pacote não depende das tipagens do DOM nem do Node.
  const match = link ? /^https?:\/\/([^/?#:@]+)(\/[^?#]*)?/i.exec(link) : null;
  if (!match) return false;
  if (!PORTAL_FILE_HOSTS.includes(match[1]!.toLowerCase())) return false;
  return /exibirArquivo\.aspx|Download|\.pdf$/i.test(match[2] ?? '');
}
