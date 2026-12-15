import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import type { UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { REPORT_MONTHS } from './monthlyReport.js';

/** Disponibilidade de um conjunto de leituras: parcela no ar e quantos dias têm leitura. */
export interface UptimeCell {
  readonly percent: number;
  readonly days: number;
}

export interface RankingRow {
  readonly uf: UF;
  /** Todas as leituras da UF no mês, somando os documentos. */
  readonly overall: UptimeCell;
  /** Por documento; `null` quando o documento não teve leitura na UF no mês. */
  readonly documents: Readonly<Record<string, UptimeCell | null>>;
}

export interface Ranking {
  /** Mês do ranking (`AAAA-MM`), ou `null` sem nenhuma leitura. */
  readonly month: string | null;
  /** Meses com leitura, do mais recente ao mais antigo (no máximo `REPORT_MONTHS`). */
  readonly months: string[];
  /** Da UF mais disponível para a menos; empate fica na ordem alfabética da sigla. */
  readonly rows: RankingRow[];
}

interface Acc {
  up: number;
  total: number;
  days: Set<string>;
}

const cell = (acc: Acc): UptimeCell => ({
  percent: (acc.up / acc.total) * 100,
  days: acc.days.size,
});

/**
 * Ranking de disponibilidade das UFs num mês, a partir dos contadores por dia
 * (`uptime-daily.json`). A nota geral de cada UF soma as leituras de todos os
 * documentos medidos nela, então pesa mais o que é lido mais vezes. Sem `month`,
 * usa o mais recente com leitura.
 */
export function buildRanking(
  daily: UptimeDailyDTO,
  documents: readonly string[],
  month?: string
): Ranking {
  const months = [...new Set(Object.keys(daily.days).map((day) => day.slice(0, 7)))]
    .sort()
    .reverse()
    .slice(0, REPORT_MONTHS);
  const chosen = month && months.includes(month) ? month : (months[0] ?? null);
  if (!chosen) return { month: null, months, rows: [] };

  const overall = new Map<UF, Acc>();
  const byDoc = new Map<string, Acc>();
  for (const [day, services] of Object.entries(daily.days)) {
    if (!day.startsWith(chosen)) continue;
    for (const uf of ALL_UFS) {
      for (const document of documents) {
        const counter = services[`${document}:${uf}`];
        if (!counter || counter[1] === 0) continue;
        for (const [map, key] of [
          [overall, uf],
          [byDoc, `${document}:${uf}`],
        ] as const) {
          const acc = (map as Map<string, Acc>).get(key) ?? { up: 0, total: 0, days: new Set() };
          acc.up += counter[0];
          acc.total += counter[1];
          acc.days.add(day);
          (map as Map<string, Acc>).set(key, acc);
        }
      }
    }
  }

  const rows = [...overall.entries()]
    .map(([uf, acc]) => ({
      uf,
      overall: cell(acc),
      documents: Object.fromEntries(
        documents.map((document) => {
          const acc = byDoc.get(`${document}:${uf}`);
          return [document, acc ? cell(acc) : null];
        })
      ),
    }))
    .sort((a, b) => b.overall.percent - a.overall.percent || a.uf.localeCompare(b.uf));
  return { month: chosen, months, rows };
}
