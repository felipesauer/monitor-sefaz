import type {
  MonthlyReportDTO,
  MonthlyReportIncidentDTO,
  MonthlyReportsFileDTO,
  UptimeCountDTO,
} from '@monitor-sefaz/contracts';
import { formatUptime } from './monthlyReport.js';
import { rankExtremes, tiedLabel } from './ranking.js';
import { dayKey } from './time.js';
import { pagePath, reportPage, REPORTS } from './pages.js';

/**
 * Os relatórios mensais (`monthly-reports.json`): o índice em /relatorios/ e
 * uma página fixa por mês em /relatorios/AAAA-MM/. O que vai em cada uma é
 * gravado pela coleta quando o mês fecha e não muda depois.
 */

const MONTH_FULL = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** "2026-11" → "novembro de 2026". */
export function monthName(month: string): string {
  const [year, m] = month.split('-');
  return `${MONTH_FULL[Number(m) - 1] ?? m} de ${year}`;
}

/** "2026-11" → "Novembro de 2026", para começo de frase e título. */
export function monthTitle(month: string): string {
  const name = monthName(month);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * O relatório que sai a seguir: o do mês em andamento em Brasília ("2026-12"),
 * gravado no dia 1º do mês seguinte ("01/01/2027").
 */
export function nextReport(now: number): { month: string; publishOn: string } {
  const month = dayKey(now).slice(0, 7);
  const [year, m] = month.split('-').map(Number) as [number, number];
  const publishOn = m === 12 ? `01/01/${year + 1}` : `01/${String(m + 1).padStart(2, '0')}/${year}`;
  return { month, publishOn };
}

/** Parcela no ar em %, ou `null` sem leitura. */
export function uptimePercent([up, total]: UptimeCountDTO): number | null {
  return total > 0 ? (up / total) * 100 : null;
}

/** "2026-11-11" → "11/11". */
export function shortDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** O relatório mais novo que traz a NFS-e Nacional, ou `null`. */
export function latestNfseReport(
  file: MonthlyReportsFileDTO | null | undefined
): MonthlyReportDTO | null {
  const months = file?.months ?? [];
  for (let i = months.length - 1; i >= 0; i -= 1) {
    if (months[i]!.nfse?.length) return months[i]!;
  }
  return null;
}

export function findReport(
  file: MonthlyReportsFileDTO | null | undefined,
  month: string
): MonthlyReportDTO | null {
  return file?.months.find((r) => r.month === month) ?? null;
}

/** Os meses vizinhos que têm relatório, para a navegação entre eles. */
export function reportNeighbors(
  file: MonthlyReportsFileDTO,
  month: string
): { previous: string | null; next: string | null } {
  const months = file.months.map((r) => r.month).sort();
  const before = months.filter((m) => m < month);
  const after = months.filter((m) => m > month);
  return { previous: before.at(-1) ?? null, next: after[0] ?? null };
}

/** Quantos dias tem o mês: o relatório diz se cobriu o mês inteiro. */
export function daysInMonth(month: string): number {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

/** O mês foi medido do primeiro ao último dia? */
export function coversWholeMonth(report: MonthlyReportDTO): boolean {
  return report.days >= daysInMonth(report.month);
}

/** Instante em que o mês fecha (meia-noite do dia 1 seguinte, em Brasília). */
function monthEnd(month: string): number {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return Date.UTC(m === 12 ? year + 1 : year, m === 12 ? 0 : m, 1, 3);
}

/** Duração da ocorrência; a que não voltou conta até o fim do mês. */
export function incidentDurationMs(incident: MonthlyReportIncidentDTO, month: string): number {
  const end = incident.end === null ? monthEnd(month) : Date.parse(incident.end);
  return Math.max(0, end - Date.parse(incident.start));
}

const COUNT = new Intl.NumberFormat('pt-BR');

function ocorrencias(n: number): string {
  return n === 0
    ? 'nenhuma ocorrência'
    : n === 1
      ? '1 ocorrência'
      : `${COUNT.format(n)} ocorrências`;
}

type ReportUf = MonthlyReportDTO['ufs'][number];

/** Os estados no primeiro e no último lugar do mês, com quem empatou. */
export function reportExtremes(report: MonthlyReportDTO): { best: ReportUf[]; worst: ReportUf[] } {
  return rankExtremes(report.ufs, (row) => uptimePercent(row.uptime));
}

/** A sigla de quem ficou sozinho no lugar, ou quantos estados empataram nele. */
export function ufOrTie(rows: readonly ReportUf[]): string {
  return rows.length === 1 ? rows[0]!.uf : tiedLabel(rows.length);
}

/**
 * A frase do mês: "Em novembro de 2026, os webservices da SEFAZ ficaram
 * 99,87% do tempo no ar, com 42 ocorrências. A UF mais disponível foi SP e a
 * menos, MT." Num empate, diz quantos: "Mais disponível: 26 estados empatados.
 * Menos disponível: MT."
 */
export function reportHeadline(report: MonthlyReportDTO): string {
  const overall = uptimePercent(report.uptime);
  const { best, worst } = reportExtremes(report);
  const parts = [
    `Em ${monthName(report.month)}, os webservices da SEFAZ ficaram ` +
      `${overall === null ? 'sem leitura' : `${formatUptime(overall)} do tempo no ar`}, ` +
      `com ${ocorrencias(report.incidentCount)}.`,
  ];
  if (best.length === 1 && worst.length === 1) {
    parts.push(`A UF mais disponível foi ${best[0]!.uf} e a menos, ${worst[0]!.uf}.`);
  } else if (worst.length > 0) {
    parts.push(`Mais disponível: ${ufOrTie(best)}. Menos disponível: ${ufOrTie(worst)}.`);
  } else if (best.length > 1) {
    parts.push('Todos os estados empataram.');
  }
  return parts.join(' ');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * O id do `<script type="application/json">` com os relatórios, que o
 * pré-render põe no head das páginas de relatório: o navegador hidrata com os
 * mesmos dados do HTML, sem esperar um fetch.
 */
export const REPORTS_SEED_ID = 'seed-monthly-reports';

/** Caminho do feed dos relatórios, relativo à raiz do site. */
export const REPORTS_FEED_PATH = `${pagePath(REPORTS)}feed.xml`;
export const REPORTS_FEED_TITLE = 'Monitor SEFAZ: relatórios mensais';

/** Um item de RSS por relatório: o título, o link da página do mês e a frase dele. */
export function reportFeedItem(report: MonthlyReportDTO, siteUrl: string): string {
  const link = `${siteUrl}${pagePath(reportPage(report.month))}`;
  return [
    '    <item>',
    `      <title>${escapeXml(`Relatório de ${monthName(report.month)}`)}</title>`,
    `      <link>${escapeXml(link)}</link>`,
    `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
    `      <pubDate>${new Date(report.generatedAt).toUTCString()}</pubDate>`,
    `      <description>${escapeXml(reportHeadline(report))}</description>`,
    '    </item>',
  ].join('\n');
}

/** Feed RSS 2.0 só dos relatórios, do mais recente ao mais antigo. */
export function renderReportsFeed(file: MonthlyReportsFileDTO, siteUrl: string): string {
  const reports = [...file.months].sort((a, b) => b.month.localeCompare(a.month));
  const built = reports[0]?.generatedAt ?? new Date(0).toISOString();
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(REPORTS_FEED_TITLE)}</title>`,
    `    <link>${escapeXml(`${siteUrl}${pagePath(REPORTS)}`)}</link>`,
    `    <atom:link href="${escapeXml(`${siteUrl}${REPORTS_FEED_PATH}`)}" rel="self" type="application/rss+xml" />`,
    '    <description>Um relatório por mês: quanto tempo a SEFAZ de cada estado ficou no ar e as maiores ocorrências.</description>',
    '    <language>pt-BR</language>',
    `    <lastBuildDate>${new Date(built).toUTCString()}</lastBuildDate>`,
    ...reports.map((r) => reportFeedItem(r, siteUrl)),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
