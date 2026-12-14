import type { StatusSnapshotDTO, SummaryDTO } from './schemas.js';

/**
 * Chave do KV com a rodada inteira: resumo, snapshot e histórico compacto.
 *
 * Substitui o par `latest:v1` + `history:v1`. Com duas chaves, cada coleta
 * custava duas escritas: ~290 coletas/dia davam ~580 das 1.000 escritas/dia do
 * free tier, e a Cloudflare avisava todo dia que a cota passou da metade. Numa
 * chave só, cada coleta custa uma escrita (~290/dia).
 */
export const KV_ROUND_KEY = 'round:v2';

/**
 * As três partes da rodada, ainda como texto: quem as serve não precisa (nem
 * deve, no Worker do plano Free) fazer parse.
 */
export interface KvRoundText {
  readonly summary: string;
  readonly status: string;
  readonly history: string;
}

/**
 * Junta resumo, snapshot e o histórico compacto (já serializado) num único
 * valor, um por linha. A quebra de linha é um separador seguro porque
 * `JSON.stringify` sem indentação nunca a emite: dentro de strings ela sai
 * escapada. Assim o Worker separa as partes com `indexOf`, sem `JSON.parse`.
 */
export function encodeKvRound(
  summary: SummaryDTO,
  status: StatusSnapshotDTO,
  historyJson: string
): string {
  if (historyJson.includes('\n')) {
    throw new Error('o histórico precisa vir de JSON.stringify sem indentação');
  }
  return `${JSON.stringify(summary)}\n${JSON.stringify(status)}\n${historyJson}`;
}

/** Separa o valor gravado por `encodeKvRound`. Formato inesperado → `null`. */
export function decodeKvRound(text: string): KvRoundText | null {
  const first = text.indexOf('\n');
  if (first <= 0) return null;
  const second = text.indexOf('\n', first + 1);
  if (second <= first + 1 || second === text.length - 1) return null;
  if (text.indexOf('\n', second + 1) !== -1) return null;
  return {
    summary: text.slice(0, first),
    status: text.slice(first + 1, second),
    history: text.slice(second + 1),
  };
}
