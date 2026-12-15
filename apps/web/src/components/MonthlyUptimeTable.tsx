import { CalendarRange } from 'lucide-react';
import type { UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { DOC_LABEL, ofUf } from '../lib/labels.js';
import { buildMonthlyReport, formatMonth, formatUptime } from '../lib/monthlyReport.js';
import type { UF } from '@monitor-sefaz/catalog';

interface MonthlyUptimeTableProps {
  uf: UF;
  daily: UptimeDailyDTO;
  documents: readonly string[];
}

/** Cor do número: verde a partir de 99,5%, amarelo a partir de 98%, vermelho abaixo. */
function uptimeColor(percent: number): string {
  if (percent >= 99.5) return 'var(--ok)';
  if (percent >= 98) return 'var(--slow)';
  return 'var(--down)';
}

function formatDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

/**
 * Relatório mensal da UF: a disponibilidade de cada documento em cada um dos
 * últimos meses, somada das leituras de 5 em 5 minutos. Sem leitura nenhuma
 * (antes da primeira coleta que grava o arquivo), não aparece.
 */
export function MonthlyUptimeTable({ uf, daily, documents }: MonthlyUptimeTableProps) {
  const report = buildMonthlyReport(daily, uf, documents);
  if (report.rows.length === 0) return null;

  return (
    <section
      className="rounded-xl border p-4 sm:p-5"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <CalendarRange className="h-4 w-4" style={{ color: 'var(--link)' }} />
        Disponibilidade por mês {ofUf(uf)}
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead>
            <tr className="text-xs uppercase tracking-wide" style={{ color: 'var(--text-dim)' }}>
              <th scope="col" className="pb-2 pr-4 font-semibold">
                Documento
              </th>
              {report.months.map((month) => (
                <th key={month} scope="col" className="pb-2 pr-4 text-right font-semibold">
                  {formatMonth(month)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.document} className="border-t">
                <th scope="row" className="py-2 pr-4 font-medium">
                  {DOC_LABEL[row.document] ?? row.document}
                </th>
                {row.cells.map((cell, i) => (
                  <td
                    key={report.months[i]}
                    className="py-2 pr-4 text-right"
                    title={cell ? `${cell.days} dia(s) com leitura no mês` : undefined}
                    style={{ color: cell ? uptimeColor(cell.percent) : 'var(--text-dim)' }}
                  >
                    {cell ? formatUptime(cell.percent) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Parcela das leituras de 5 em 5 minutos em que o serviço estava no ar (contingência conta
        como no ar), no horário de Brasília.
        {report.since && ` Contando desde ${formatDay(report.since)}.`} Leituras sem dados da fonte
        não entram na conta.
      </p>
    </section>
  );
}
