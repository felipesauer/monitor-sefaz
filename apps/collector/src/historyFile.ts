import {
  historyPointSchema,
  type HistoryFileDTO,
  type HistoryPointDTO,
  type ServiceStatusDTO,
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

/** Acrescenta a rodada ao histórico e tira os pontos mais velhos que `retentionMs`. */
export function appendHistory(
  history: HistoryFileDTO,
  services: ServiceStatusDTO[],
  generatedAt: string,
  retentionMs: number
): HistoryFileDTO {
  const cutoff = Date.parse(generatedAt) - retentionMs;
  const series: Record<string, HistoryPointDTO[]> = { ...history.series };

  for (const s of services) {
    const point: HistoryPointDTO = {
      timestamp: generatedAt,
      state: s.state,
      cStat: s.cStat,
      latencyMs: s.latencyMs,
      source: s.source,
    };
    const prev = series[s.id] ?? [];
    series[s.id] = [...prev, point].filter((p) => Date.parse(p.timestamp) >= cutoff);
  }

  // Poda também os IDs AUSENTES da coleta atual (UF/doc que sumiu da fonte, ou
  // coleta parcial sob fallback): sem isso suas séries nunca expiravam e o
  // history.json crescia sem limite, servindo pontos fora da janela de retenção.
  for (const id of Object.keys(series)) {
    const pruned = series[id]!.filter((p) => Date.parse(p.timestamp) >= cutoff);
    if (pruned.length === 0) {
      delete series[id];
    } else {
      series[id] = pruned;
    }
  }

  return { updatedAt: generatedAt, series };
}
