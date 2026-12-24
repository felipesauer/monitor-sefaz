import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import type { UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { formatUptime, REPORT_MONTHS } from './monthlyReport.js';

/** Disponibilidade de um conjunto de leituras: parcela no ar e quantos dias têm leitura. */
export interface UptimeCell {
  readonly percent: number;
  readonly days: number;
}

export interface RankingRow {
  readonly uf: UF;
  /** Lugar no ranking, a partir de 1; quem empata divide o mesmo (veja `rankPositions`). */
  readonly position: number;
  /** Todas as leituras da UF no mês, somando os documentos. */
  readonly overall: UptimeCell;
  /** Por documento; `null` quando o documento não teve leitura na UF no mês. */
  readonly documents: Readonly<Record<string, UptimeCell | null>>;
  /** Cada dia do mês até o último com leitura: a parcela no ar, ou `null` sem leitura. */
  readonly perDay: readonly { day: string; ratio: number | null }[];
}

export interface Ranking {
  /** Mês do ranking (`AAAA-MM`), ou `null` sem nenhuma leitura. */
  readonly month: string | null;
  /** Meses com leitura, do mais recente ao mais antigo (no máximo `REPORT_MONTHS`). */
  readonly months: string[];
  /** Da UF mais disponível para a menos; o empate exato fica na ordem alfabética da sigla. */
  readonly rows: RankingRow[];
  /** Cada documento somando todas as UFs; `null` sem leitura no mês. */
  readonly byDocument: Readonly<Record<string, UptimeCell | null>>;
}

interface Acc {
  up: number;
  total: number;
  days: Set<string>;
}

/**
 * Lugares de uma lista já ordenada da mais para a menos disponível. Empata quem
 * mostra o mesmo número na tela, e o seguinte pula os empatados: 1º, 1º, 3º.
 */
export function rankPositions(percents: readonly (number | null)[]): number[] {
  const shown = percents.map((p) => (p === null ? null : formatUptime(p)));
  return shown.map((text) => shown.indexOf(text) + 1);
}

/**
 * As linhas empatadas no primeiro e no último lugar; sem `worst` com uma linha só ou com
 * todas empatadas, porque aí ninguém está atrás.
 */
export function rankExtremes<T>(
  rows: readonly T[],
  percentOf: (row: T) => number | null
): { best: T[]; worst: T[] } {
  const positions = rankPositions(rows.map(percentOf));
  const at = (position: number | undefined) => rows.filter((_, i) => positions[i] === position);
  return { best: at(1), worst: positions.at(-1) === 1 ? [] : at(positions.at(-1)) };
}

/** O que fica no lugar do menos disponível quando todos empatam. */
export const ALL_TIED = 'Nenhum: todos empataram';

/** "26 estados empatados", para o destaque de um lugar dividido. */
export function tiedLabel(count: number): string {
  return `${count} estados empatados`;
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
  if (!chosen) return { month: null, months, rows: [], byDocument: {} };

  const overall = new Map<UF, Acc>();
  const byDoc = new Map<string, Acc>();
  const docTotal = new Map<string, Acc>();
  const ufDay = new Map<string, Acc>();
  for (const [day, services] of Object.entries(daily.days)) {
    if (!day.startsWith(chosen)) continue;
    for (const uf of ALL_UFS) {
      for (const document of documents) {
        const counter = services[`${document}:${uf}`];
        if (!counter || counter[1] === 0) continue;
        for (const [map, key] of [
          [overall, uf],
          [byDoc, `${document}:${uf}`],
          [docTotal, document],
          [ufDay, `${uf}|${day}`],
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

  const monthDays = Object.keys(daily.days)
    .filter((day) => day.startsWith(chosen))
    .sort();
  const lastDay = Number(monthDays.at(-1)?.slice(8) ?? 0);
  const allDays = Array.from(
    { length: lastDay },
    (_, i) => `${chosen}-${String(i + 1).padStart(2, '0')}`
  );

  const sorted = [...overall.entries()]
    .map(([uf, acc]) => ({
      uf,
      overall: cell(acc),
      perDay: allDays.map((day) => {
        const d = ufDay.get(`${uf}|${day}`);
        return { day, ratio: d && d.total > 0 ? d.up / d.total : null };
      }),
      documents: Object.fromEntries(
        documents.map((document) => {
          const acc = byDoc.get(`${document}:${uf}`);
          return [document, acc ? cell(acc) : null];
        })
      ),
    }))
    .sort((a, b) => b.overall.percent - a.overall.percent || a.uf.localeCompare(b.uf));
  const positions = rankPositions(sorted.map((row) => row.overall.percent));
  const rows = sorted.map((row, i) => ({ ...row, position: positions[i]! }));
  const byDocument = Object.fromEntries(
    documents.map((document) => {
      const acc = docTotal.get(document);
      return [document, acc ? cell(acc) : null];
    })
  );
  return { month: chosen, months, rows, byDocument };
}

/**
 * Onde começa a barra de "Por documento": 98% quando todos ficam acima disso,
 * para as diferenças pequenas aparecerem; senão, um ponto abaixo do inteiro
 * do pior, para nenhum documento ficar com a barra vazia ou quase.
 */
export function uptimeBarFloor(percents: number[]): number {
  const worst = Math.min(...percents);
  if (percents.length === 0 || worst >= 98) return 98;
  return Math.max(0, Math.floor(worst) - 1);
}
