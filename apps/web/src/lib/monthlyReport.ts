import { monthlyUptime, type UptimeDailyDTO } from '@monitor-sefaz/contracts';

/** Meses mostrados no relatório: os mais recentes com leitura. */
export const REPORT_MONTHS = 6;

export interface MonthlyReportRow {
  readonly document: string;
  /** Um valor por mês de `months`; `null` quando o mês não tem leitura. */
  readonly cells: ({ readonly percent: number; readonly days: number } | null)[];
}

export interface MonthlyReport {
  /** Meses `AAAA-MM`, do mais antigo ao mais recente. */
  readonly months: string[];
  readonly rows: MonthlyReportRow[];
  /** Primeiro dia com leitura na UF (`AAAA-MM-DD`), ou `null` sem nenhum. */
  readonly since: string | null;
}

/**
 * Disponibilidade por mês de cada documento da UF, a partir dos contadores
 * por dia. Só entram os documentos com alguma leitura e os últimos
 * `REPORT_MONTHS` meses com leitura.
 */
export function buildMonthlyReport(
  daily: UptimeDailyDTO,
  uf: string,
  documents: readonly string[]
): MonthlyReport {
  const byDocument = documents.map((document) => ({
    document,
    months: monthlyUptime(daily, `${document}:${uf}`),
  }));
  const months = [...new Set(byDocument.flatMap((d) => d.months.map((m) => m.month)))]
    .sort()
    .slice(-REPORT_MONTHS);
  const rows = byDocument
    .filter((d) => d.months.length > 0)
    .map(({ document, months: data }) => ({
      document,
      cells: months.map((month) => {
        const m = data.find((x) => x.month === month);
        return m ? { percent: (m.up / m.total) * 100, days: m.days } : null;
      }),
    }));
  const ufDays = Object.entries(daily.days)
    .filter(([, services]) => documents.some((d) => (services[`${d}:${uf}`]?.[1] ?? 0) > 0))
    .map(([day]) => day)
    .sort();
  return { months, rows, since: ufDays[0] ?? null };
}

const MONTH_NAMES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** "2026-12" → "dez/2026". */
export function formatMonth(month: string): string {
  const [year, m] = month.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? m}/${year}`;
}

const PERCENT_2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Disponibilidade com duas casas, sem arredondar para cima: 99,996% vira
 * "99,99%", porque "100,00%" num mês com queda seria mentira.
 */
export function formatUptime(percent: number): string {
  return `${PERCENT_2.format(Math.floor(percent * 100) / 100)}%`;
}

/** Cor do número: verde a partir de 99,5%, amarelo a partir de 98%, vermelho abaixo. */
export function uptimeColor(percent: number): string {
  if (percent >= 99.5) return 'var(--ok)';
  if (percent >= 98) return 'var(--slow)';
  return 'var(--down)';
}
