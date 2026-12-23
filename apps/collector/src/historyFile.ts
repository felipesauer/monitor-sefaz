import {
  historyPointSchema,
  type HistoryFileDTO,
  type HistoryPointDTO,
} from '@monitor-sefaz/contracts';
import { stringOr, isRecord, loadStateFile, type Warn } from './stateFile.js';

const EPOCH = new Date(0).toISOString();

/**
 * Lê o `history.json` que a coleta completa e grava de volta. Valida ponto a ponto
 * pelo contrato, mas devolve o ponto lido: o schema tira dele a fonte que esta
 * versão não conhece, e gravar o resultado dele apagaria para sempre a fonte que
 * uma versão mais nova registrou (num rollback, por exemplo). Só o ponto inválido
 * sai; arquivo ausente ou ilegível recomeça vazio.
 */
export function loadHistory(path: string, warn?: Warn): HistoryFileDTO {
  return loadStateFile(
    path,
    () => ({ updatedAt: EPOCH, series: {} }),
    (raw, dropped) => {
      if (!isRecord(raw.series)) return null;
      const series: Record<string, HistoryPointDTO[]> = {};
      let invalid = 0;
      for (const [id, points] of Object.entries(raw.series)) {
        const list: unknown[] = Array.isArray(points) ? points : [points];
        const valid = list.filter(
          (p): p is HistoryPointDTO => historyPointSchema.safeParse(p).success
        );
        invalid += list.length - valid.length;
        if (valid.length > 0 || list.length === 0) series[id] = valid;
      }
      dropped('ponto(s)', invalid);
      return { updatedAt: stringOr(raw.updatedAt, EPOCH), series };
    },
    warn
  );
}
