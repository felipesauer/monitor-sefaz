import { existsSync, readFileSync } from 'node:fs';
import { historyFileSchema, type HistoryFileDTO } from '@monitor-sefaz/contracts';

const emptyHistory = (): HistoryFileDTO => ({ updatedAt: new Date(0).toISOString(), series: {} });

/**
 * Lê o `history.json` que a coleta completa e grava de volta. Valida pelo
 * contrato, mas devolve o JSON lido: o schema tira dos pontos a fonte que esta
 * versão não conhece, e gravar o resultado dele apagaria para sempre a fonte que
 * uma versão mais nova registrou (num rollback, por exemplo). Arquivo ausente
 * ou inválido recomeça vazio.
 */
export function loadHistory(path: string): HistoryFileDTO {
  if (!existsSync(path)) return emptyHistory();
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    historyFileSchema.parse(raw);
    return raw as HistoryFileDTO;
  } catch {
    return emptyHistory();
  }
}
