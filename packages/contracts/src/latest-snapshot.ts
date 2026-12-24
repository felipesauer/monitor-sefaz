import type { StatusSnapshotDTO, SummaryDTO } from './schemas.js';

/**
 * Chave antiga do KV com a última rodada (resumo + snapshot). O monitor usa hoje
 * `KV_ROUND_KEY` (`kv-round.ts`); fica exportada para quem consome o pacote.
 */
export const LATEST_SNAPSHOT_KEY = 'latest:v1';

/**
 * Os dois JSONs da última rodada, prontos para virar corpo de resposta.
 * Continuam como texto de propósito: quem os serve não precisa (nem deve, no
 * Worker do plano Free) fazer parse.
 */
export interface LatestSnapshotText {
  readonly summary: string;
  readonly status: string;
}

/**
 * Junta resumo e snapshot num único valor de KV, separados por uma quebra de
 * linha.
 *
 * Um valor só, e não duas chaves, por causa da cota de 1.000 escritas/dia do
 * free tier: o histórico já gasta uma escrita por rodada, e duas chaves a mais
 * deixariam a cota quase sem folga. A quebra de linha é um separador seguro
 * porque `JSON.stringify` sem indentação nunca a emite: dentro de strings ela
 * sai escapada como `\n`. Assim o Worker separa as duas partes com um
 * `indexOf`, sem `JSON.parse`.
 */
export function encodeLatestSnapshot(summary: SummaryDTO, status: StatusSnapshotDTO): string {
  return `${JSON.stringify(summary)}\n${JSON.stringify(status)}`;
}

/** Separa o valor gravado por `encodeLatestSnapshot`. Formato inesperado → `null`. */
export function decodeLatestSnapshot(text: string): LatestSnapshotText | null {
  const cut = text.indexOf('\n');
  if (cut <= 0 || cut === text.length - 1) return null;
  return { summary: text.slice(0, cut), status: text.slice(cut + 1) };
}
