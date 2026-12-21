import { extractTextItems, getDocumentProxy } from 'unpdf';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  isPortalFileLink,
  isTaxReform,
  type DeadlineDTO,
  type NewsFileDTO,
  type NewsItemDTO,
  type NoteContentDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import { IMAGE_ONLY, readActContent } from './actContent.js';
import { ACTS_LABEL } from './newsSources.js';
import { readNoteContent } from './noteContent.js';
import type { PdfDownload } from './pdfCopies.js';
import { center, readHistoryTable, SAME_ROW, type Cell } from './noteTable.js';

/** Documentos cujas Notas Técnicas têm o cronograma lido do PDF. */
const ROLLOUT_DOCUMENTS: readonly DocumentType[] = [DocumentType.BPe];

/** PDFs lidos por rodada; o resto fica para as próximas. */
export const MAX_ROLLOUT_DOWNLOADS = 8;

/** Falhas seguidas que encerram a leitura: o portal provavelmente caiu. */
const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Quantas vezes o PDF de uma publicação é tentado. Um link quebrado, que não é
 * PDF ou que o leitor não entende voltaria ao topo da fila em toda rodada e,
 * com três assim, travaria a leitura de todos os outros. Erro de rede não conta
 * (ver `isNetworkError`): só gasta tentativa a resposta que chegou e não serve.
 */
export const MAX_NOTE_ATTEMPTS = 5;

/** Códigos de erro de quem não chegou a falar com o portal. */
const NETWORK_ERROR_CODES = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ERR_NETWORK',
  'ETIMEDOUT',
]);

/**
 * O portal não respondeu: timeout, conexão recusada ou rede inalcançável. Os
 * hosts federais (portal do CT-e, da NF-e, Receita) somem assim do runner do
 * Actions em boa parte das rodadas, e respondem do Brasil em menos de 1 s. Isso
 * não diz nada do PDF, então não gasta tentativa; o freio de três falhas
 * seguidas por rodada continua valendo.
 */
export function isNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { code, errors } = err as { code?: unknown; errors?: unknown };
  if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return true;
  // IPv4 e IPv6 tentados juntos: o Node junta as duas falhas num AggregateError.
  return Array.isArray(errors) && errors.length > 0 && errors.every(isNetworkError);
}

/** Uma célula de data, como as NTs escrevem. */
const DATE_CELL =
  /^(?:at[ée] )?\d{1,2}(?:\/\d| (?:de )?\p{L}{3,} (?:de )?\d{4})|^implanta|^implementa|^j[áa] implanta|^futur/iu;

/**
 * As linhas da tabela "Histórico de atualizações" da NT, pela posição dos
 * textos: a coluna de cada data sai do cabeçalho, e cada data vai para a versão
 * mais próxima na vertical. Ler o texto corrido não serve: quando a data quebra
 * em duas linhas ("Implementação / futura"), as colunas se misturam e a data de
 * produção aparece como de homologação. Sem a tabela, lista vazia.
 */
export function parseRolloutTable(pages: readonly (readonly Cell[])[]): RolloutRowDTO[] {
  const table = readHistoryTable(pages);
  if (!table) return [];
  const { below, versions, homologation, production, left } = table;
  const last = versions.at(-1)!;
  const split = (center(homologation) + center(production)) / 2;
  const rows = versions.map((v) => ({
    cell: v,
    homologation: [] as string[],
    production: [] as string[],
  }));
  const nearest = (y: number) =>
    rows.reduce((best, row) => (Math.abs(row.cell.y - y) < Math.abs(best.cell.y - y) ? row : best));
  for (const side of ['homologation', 'production'] as const) {
    let row: (typeof rows)[number] | undefined;
    const column = below
      .filter((c) => c.x >= left && c.y > last.y - 20)
      .filter((c) => (side === 'production' ? center(c) >= split : center(c) < split))
      .filter((c) => DATE_CELL.test(c.str))
      .sort((a, b) => b.y - a.y);
    for (const cell of column) {
      if (!row || !/^futur/i.test(cell.str)) row = nearest(cell.y);
      row[side].push(cell.str);
    }
  }

  const repeated = (version: string) => versions.filter((v) => v.str === version).length > 1;
  return rows
    .filter((row) => row.homologation.length > 0 || row.production.length > 0)
    .map((row) => ({
      version: row.cell.str,
      scope: repeated(row.cell.str)
        ? (below.find(
            (c) =>
              c.x > row.cell.x + row.cell.width &&
              c.x < left &&
              /\p{L}{2}/u.test(c.str) &&
              Math.abs(c.y - row.cell.y) <= SAME_ROW
          )?.str ?? null)
        : null,
      homologation: row.homologation.join(' ') || null,
      production: row.production.join(' ') || null,
    }));
}

/** O que o PDF de uma NT diz além do título. */
export interface NoteDetails {
  readonly rollout: RolloutRowDTO[];
  readonly taxReform: boolean;
  readonly note: NoteContentDTO;
  /** Só nos atos: as datas de obrigatoriedade do BP-e. */
  readonly deadlines?: DeadlineDTO[];
  readonly publishedAt?: string | null;
  readonly aboutBpe?: boolean;
}

const isAct = (item: Pick<NewsItemDTO, 'source'>): boolean => item.source === ACTS_LABEL;

/** Lê o PDF de uma Nota Técnica ou, com `act`, o de um ato conjunto. */
export async function readNotePdf(bytes: Uint8Array, act = false): Promise<NoteDetails> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const { items } = await extractTextItems(pdf);
    const text = items
      .flat()
      .map((i) => i.str)
      .join(' ');
    const taxReform = isTaxReform(text);
    if (act) {
      const { aboutBpe, excerpts, deadlines, date } = readActContent(text);
      return {
        rollout: [],
        taxReform,
        note: { impact: [], changes: excerpts, events: [], rules: [] },
        deadlines,
        publishedAt: date,
        aboutBpe,
      };
    }
    return {
      rollout: parseRolloutTable(items),
      taxReform,
      note: readNoteContent(items, taxReform),
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/**
 * Ato já lido que ficou sem data, mas com texto: a leitura da data falhava com o
 * espaço antes da vírgula ("Nº 13 , DE 30 DE NOVEMBRO"). Volta para a fila até
 * `MAX_NOTE_ATTEMPTS`; o PDF só de imagem não tem data para ler e fica de fora.
 */
const needsActDate = (item: NewsItemDTO): boolean =>
  isAct(item) &&
  item.note !== undefined &&
  !item.publishedAt &&
  !item.note.changes.includes(IMAGE_ONLY);

const needsRollout = (item: NewsItemDTO): boolean =>
  (item.note === undefined || needsActDate(item)) &&
  // Só arquivos dos portais oficiais: o link vem raspado de uma página de portal.
  isPortalFileLink(item.link) &&
  (item.noteAttempts ?? 0) < MAX_NOTE_ATTEMPTS &&
  (isAct(item) ||
    (item.category === 'technical-note' &&
      item.documents.some((d) => ROLLOUT_DOCUMENTS.includes(d))));

/**
 * Lê o PDF das Notas Técnicas que ainda não têm cronograma, as mais recentes
 * primeiro. Cada NT é lida uma vez só; a que falha fica para a próxima rodada,
 * até `MAX_NOTE_ATTEMPTS` vezes (erro de rede não conta).
 */
export async function addRollouts(
  feed: NewsFileDTO,
  download: PdfDownload,
  read: (bytes: Uint8Array, act: boolean) => Promise<NoteDetails> = readNotePdf,
  max = MAX_ROLLOUT_DOWNLOADS
): Promise<{ feed: NewsFileDTO; added: number; failed: string[] }> {
  const details = new Map<string, NoteDetails>();
  // Só as falhas que gastam tentativa: o erro de rede fica de fora.
  const failedIds = new Set<string>();
  const failed: string[] = [];
  let failuresInARow = 0;
  // Os que já falharam vão para o fim da fila (a ordem é estável): um PDF quebrado
  // não passa na frente de um que nunca foi tentado.
  const queue = feed.items
    .filter(needsRollout)
    .sort((a, b) => (a.noteAttempts ?? 0) - (b.noteAttempts ?? 0))
    .slice(0, max);
  for (const item of queue) {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) break;
    try {
      const bytes = await download(item.link!);
      if (!bytes) throw new Error('a resposta não é um PDF');
      details.set(item.id, await read(bytes, isAct(item)));
      failuresInARow = 0;
    } catch (err) {
      failuresInARow += 1;
      if (!isNetworkError(err)) failedIds.add(item.id);
      failed.push(`${item.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const items = feed.items.map((item) => {
    const found = details.get(item.id);
    // Releitura de ato que de novo não achou a data: gasta tentativa, para não
    // baixar o mesmo PDF em toda rodada.
    if (found && needsActDate(item) && !found.publishedAt) {
      return { ...item, noteAttempts: (item.noteAttempts ?? 0) + 1 };
    }
    if (!found) {
      return failedIds.has(item.id)
        ? { ...item, noteAttempts: (item.noteAttempts ?? 0) + 1 }
        : item;
    }
    // A leitura deu certo: o contador de falhas não vale mais.
    const rest: NewsItemDTO = { ...item };
    delete rest.noteAttempts;
    return {
      ...rest,
      rollout: found.rollout,
      taxReform: item.taxReform || found.taxReform,
      note: found.note,
      publishedAt: item.publishedAt ?? found.publishedAt ?? null,
      ...(found.deadlines?.length ? { deadlines: found.deadlines } : {}),
      // O título do ato não cita o BP-e; o texto dele, sim.
      ...(found.aboutBpe ? { documents: [...new Set([...item.documents, DocumentType.BPe])] } : {}),
    };
  });
  return { feed: { ...feed, items }, added: details.size, failed };
}
