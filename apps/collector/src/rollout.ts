import { extractTextItems, getDocumentProxy } from 'unpdf';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  isTaxReform,
  type DeadlineDTO,
  type NewsFileDTO,
  type NewsItemDTO,
  type NoteContentDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import { readActContent } from './actContent.js';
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

const needsRollout = (item: NewsItemDTO): boolean =>
  item.note === undefined &&
  item.link !== null &&
  (isAct(item) ||
    (item.category === 'technical-note' &&
      item.documents.some((d) => ROLLOUT_DOCUMENTS.includes(d))));

/**
 * Lê o PDF das Notas Técnicas que ainda não têm cronograma, as mais recentes
 * primeiro. Cada NT é lida uma vez só; a que falha fica para a próxima rodada.
 */
export async function addRollouts(
  feed: NewsFileDTO,
  download: PdfDownload,
  read: (bytes: Uint8Array, act: boolean) => Promise<NoteDetails> = readNotePdf,
  max = MAX_ROLLOUT_DOWNLOADS
): Promise<{ feed: NewsFileDTO; added: number; failed: string[] }> {
  const details = new Map<string, NoteDetails>();
  const failed: string[] = [];
  let failuresInARow = 0;
  for (const item of feed.items.filter(needsRollout).slice(0, max)) {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) break;
    try {
      const bytes = await download(item.link!);
      if (!bytes) throw new Error('a resposta não é um PDF');
      details.set(item.id, await read(bytes, isAct(item)));
      failuresInARow = 0;
    } catch (err) {
      failuresInARow += 1;
      failed.push(`${item.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const items = feed.items.map((item) => {
    const found = details.get(item.id);
    return found
      ? {
          ...item,
          rollout: found.rollout,
          taxReform: item.taxReform || found.taxReform,
          note: found.note,
          publishedAt: item.publishedAt ?? found.publishedAt ?? null,
          ...(found.deadlines?.length ? { deadlines: found.deadlines } : {}),
          // O título do ato não cita o BP-e; o texto dele, sim.
          ...(found.aboutBpe
            ? { documents: [...new Set([...item.documents, DocumentType.BPe])] }
            : {}),
        }
      : item;
  });
  return { feed: { ...feed, items }, added: details.size, failed };
}
