import type { DocumentType } from '@monitor-sefaz/catalog';

/** O motivo vai para uma linha de log: um HTML inteiro no texto do erro não cabe. */
const MAX_REASON_CHARS = 160;

/** O texto de um erro numa linha só. */
export function reasonOf(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim();
  return text.length > MAX_REASON_CHARS ? `${text.slice(0, MAX_REASON_CHARS - 1)}…` : text;
}

/**
 * Os documentos que não foram lidos e por quê, numa linha: "NFe, CTe: timeout; BPe: HTTP 403".
 * Se todos falharam pelo mesmo motivo, só ele; `undefined` sem nenhuma falha.
 */
export function readError(
  documents: readonly DocumentType[],
  settled: readonly PromiseSettledResult<unknown>[]
): string | undefined {
  const byReason = new Map<string, DocumentType[]>();
  for (const [i, result] of settled.entries()) {
    if (result.status !== 'rejected') continue;
    const reason = reasonOf(result.reason);
    byReason.set(reason, [...(byReason.get(reason) ?? []), documents[i]!]);
  }
  if (byReason.size === 0) return undefined;
  return [...byReason]
    .map(([reason, failed]) =>
      failed.length === documents.length ? reason : `${failed.join(', ')}: ${reason}`
    )
    .join('; ');
}
