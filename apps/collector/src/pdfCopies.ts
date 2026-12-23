import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wantsPdfCopy, type NewsFileDTO, type NewsItemDTO } from '@monitor-sefaz/contracts';
import { isNetworkError } from './rollout.js';
import { isRecord, loadStateFile } from './stateFile.js';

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

/** As falhas de um PDF que ainda não tem cópia. */
export interface PdfFailure {
  /** Respostas que chegaram e não serviram. Erro de rede não conta (ADR-54). */
  readonly attempts: number;
  /** A última falha, de qualquer tipo (ISO 8601). */
  readonly at: string;
}

/** Por nome da cópia (`pdf-failures.json`): só os que falharam e seguem na lista. */
export type PdfFailures = Readonly<Record<string, PdfFailure>>;

/**
 * Depois disto, um PDF que não serve (grande demais, link quebrado) é tentado só uma vez
 * por hora, em vez de a cada 5 minutos. Não desiste de vez: o portal também responde com
 * página de erro enquanto está em manutenção.
 */
export const MAX_PDF_ATTEMPTS = 5;
const RETRY_AFTER_MS = 60 * 60 * 1000;

/** Lê o arquivo da rodada anterior; ausente ou ilegível, ninguém falhou ainda. */
export function loadPdfFailures(path: string): PdfFailures {
  return loadStateFile<PdfFailures>(
    path,
    () => ({}),
    (raw) =>
      Object.fromEntries(
        Object.entries(raw).filter((entry): entry is [string, PdfFailure] => {
          const f = entry[1];
          return (
            isRecord(f) &&
            Number.isInteger(f.attempts) &&
            typeof f.at === 'string' &&
            !Number.isNaN(Date.parse(f.at))
          );
        })
      )
  );
}

/** Nome da cópia: só do link, para a mesma publicação dar sempre o mesmo arquivo. */
export function pdfCopyFileName(link: string): string {
  return `${createHash('sha256').update(link).digest('hex').slice(0, 16)}.pdf`;
}

/**
 * O mesmo `download`, mas lendo a cópia guardada em `dir` quando há uma: o PDF da NF-e já
 * foi baixado pela rodada das cópias, e o portal dela some do runner do Actions.
 */
export function preferPdfCopy(dir: string, download: PdfDownload): PdfDownload {
  return (url) => {
    const path = join(dir, pdfCopyFileName(url));
    return existsSync(path) ? Promise.resolve(new Uint8Array(readFileSync(path))) : download(url);
  };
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
  /** As falhas a guardar para a próxima rodada. */
  failures: PdfFailures;
}

/**
 * Mantém em `dir` as cópias dos PDFs que o Worker não alcança (o Portal da
 * NF-e) e marca no feed quais publicações têm cópia (`pdfCopy`). Baixa só o que
 * falta, apaga o que saiu da lista e nunca segura a coleta: uma falha deixa a
 * publicação sem cópia, e o site cai no Worker ou no link de baixar.
 *
 * Quem já falhou vai para o fim da fila: a rodada para em `maxFailures` falhas
 * seguidas, e três PDFs ruins no topo travavam as cópias de todos os outros. Um erro
 * de rede também manda para o fim, mas não gasta tentativa.
 */
export async function syncPdfCopies(
  feed: NewsFileDTO,
  dir: string,
  download: PdfDownload,
  limits: PdfCopyLimits = DEFAULT_PDF_COPY_LIMITS,
  previous: PdfFailures = {},
  now: string = new Date().toISOString()
): Promise<PdfCopyResult> {
  mkdirSync(dir, { recursive: true });
  const wanted = wantedPdfCopies(feed.items, limits.maxFiles);
  let added = 0;
  let failed = 0;
  let failuresInARow = 0;
  let downloads = 0;

  const failures: Record<string, PdfFailure> = {};
  const queue: [name: string, link: string][] = [];
  for (const [name, link] of wanted) {
    if (existsSync(join(dir, name))) continue;
    const failure = previous[name];
    if (failure) failures[name] = failure;
    const resting =
      failure !== undefined &&
      failure.attempts >= MAX_PDF_ATTEMPTS &&
      Date.parse(now) - Date.parse(failure.at) < RETRY_AFTER_MS;
    if (!resting) queue.push([name, link]);
  }
  // Menos tentativas primeiro e, entre iguais, a falha mais antiga; quem nunca falhou
  // vem antes de todos, na ordem do feed (a ordenação é estável).
  queue.sort(([a], [b]) => {
    const [x, y] = [failures[a], failures[b]];
    return (x?.attempts ?? 0) - (y?.attempts ?? 0) || (x?.at ?? '').localeCompare(y?.at ?? '');
  });

  const fail = (name: string, spendsAttempt: boolean): void => {
    failed += 1;
    failures[name] = {
      attempts: (failures[name]?.attempts ?? 0) + (spendsAttempt ? 1 : 0),
      at: now,
    };
  };

  for (const [name, link] of queue) {
    if (downloads >= limits.maxDownloads || failuresInARow >= limits.maxFailures) break;
    downloads += 1;
    try {
      const bytes = await download(link);
      if (!bytes) {
        fail(name, true);
        continue;
      }
      writeFileSync(join(dir, name), bytes);
      delete failures[name];
      added += 1;
      failuresInARow = 0;
    } catch (err) {
      fail(name, !isNetworkError(err));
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
  return { feed: { ...feed, items }, added, removed, failed, failures };
}
