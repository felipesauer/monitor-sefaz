import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wantsPdfCopy, type NewsFileDTO, type NewsItemDTO } from '@monitor-sefaz/contracts';

/** Baixa um PDF; `null` quando a resposta não é um PDF. Erro de rede lança. */
export type PdfDownload = (url: string) => Promise<Uint8Array | null>;

export interface PdfCopyLimits {
  /** Quantos PDFs guardar: os das publicações mais recentes do feed. */
  maxFiles: number;
  /** Quantos baixar numa rodada; o resto fica para as próximas. */
  maxDownloads: number;
  /** Falhas seguidas que encerram a rodada (o portal provavelmente caiu). */
  maxFailures: number;
}

/**
 * 40 arquivos cobrem com folga o que aparece na primeira página da aba de
 * notícias. 10 downloads por rodada deixam a coleta de 5 minutos rápida mesmo
 * no primeiro preenchimento (40 arquivos em 4 rodadas).
 */
export const DEFAULT_PDF_COPY_LIMITS: PdfCopyLimits = {
  maxFiles: 40,
  maxDownloads: 10,
  maxFailures: 3,
};

/** Nome da cópia: só do link, para a mesma publicação dar sempre o mesmo arquivo. */
export function pdfCopyFileName(link: string): string {
  return `${createHash('sha256').update(link).digest('hex').slice(0, 16)}.pdf`;
}

/** As publicações que devem ter cópia, na ordem do feed: nome → link. */
export function wantedPdfCopies(
  items: readonly NewsItemDTO[],
  maxFiles: number
): Map<string, string> {
  const wanted = new Map<string, string>();
  for (const item of items) {
    if (wanted.size >= maxFiles) break;
    if (item.link && wantsPdfCopy(item.link)) wanted.set(pdfCopyFileName(item.link), item.link);
  }
  return wanted;
}

export interface PdfCopyResult {
  feed: NewsFileDTO;
  added: number;
  removed: number;
  failed: number;
}

/**
 * Mantém em `dir` as cópias dos PDFs que o Worker não alcança (o Portal da
 * NF-e) e marca no feed quais publicações têm cópia (`pdfCopy`). Baixa só o que
 * falta, apaga o que saiu da lista e nunca segura a coleta: uma falha deixa a
 * publicação sem cópia, e o site cai no Worker ou no link de baixar.
 */
export async function syncPdfCopies(
  feed: NewsFileDTO,
  dir: string,
  download: PdfDownload,
  limits: PdfCopyLimits = DEFAULT_PDF_COPY_LIMITS
): Promise<PdfCopyResult> {
  mkdirSync(dir, { recursive: true });
  const wanted = wantedPdfCopies(feed.items, limits.maxFiles);
  let added = 0;
  let failed = 0;
  let failuresInARow = 0;
  let downloads = 0;

  for (const [name, link] of wanted) {
    if (existsSync(join(dir, name))) continue;
    if (downloads >= limits.maxDownloads || failuresInARow >= limits.maxFailures) break;
    downloads += 1;
    try {
      const bytes = await download(link);
      if (!bytes) {
        failed += 1;
        continue;
      }
      writeFileSync(join(dir, name), bytes);
      added += 1;
      failuresInARow = 0;
    } catch {
      failed += 1;
      failuresInARow += 1;
    }
  }

  let removed = 0;
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.pdf') && !wanted.has(file)) {
      rmSync(join(dir, file), { force: true });
      removed += 1;
    }
  }

  const items = feed.items.map((item) => {
    const rest: NewsItemDTO = { ...item };
    delete rest.pdfCopy;
    const name = item.link ? pdfCopyFileName(item.link) : null;
    return name && wanted.has(name) && existsSync(join(dir, name))
      ? { ...rest, pdfCopy: name }
      : rest;
  });
  return { feed: { ...feed, items }, added, removed, failed };
}
