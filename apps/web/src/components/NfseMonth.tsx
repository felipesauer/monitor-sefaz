import type { ReactNode } from 'react';
import type { MonthlyReportDTO } from '@monitor-sefaz/contracts';
import { NO_DATA } from '../lib/labels.js';
import { formatUptime, uptimeColor } from '../lib/monthlyReport.js';
import { daysInMonth, monthName, uptimePercent } from '../lib/reports.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
const COUNT = new Intl.NumberFormat('pt-BR');

/** O papel de cada API, em poucas palavras. */
const ROLE: Record<string, string> = {
  sefin: 'Emissão',
  adn: 'Consulta',
};

function drops(n: number): string {
  if (n === 0) return 'nenhuma queda';
  return `${COUNT.format(n)} ${n === 1 ? 'queda' : 'quedas'}`;
}

/**
 * A NFS-e Nacional num mês fechado: quanto tempo a Sefin e o ADN ficaram no ar
 * e quantas quedas tiveram. Vai no relatório do mês e na página da NFS-e.
 */
export function NfseMonth({
  report,
  id,
  title,
  children,
}: {
  report: MonthlyReportDTO;
  id: string;
  title: string;
  children?: ReactNode;
}) {
  const rows = report.nfse ?? [];
  if (!rows.length) return null;
  const total = daysInMonth(report.month);
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <h2 id={id} className="text-xl font-semibold">
        {title}
      </h2>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {rows.map((r) => {
          const percent = uptimePercent(r.uptime);
          return (
            <div key={r.id} className="flex flex-col gap-1">
              <dt className="text-xs font-bold uppercase tracking-wide" style={dim}>
                {ROLE[r.id] ? `${ROLE[r.id]} (${r.name})` : r.name}
              </dt>
              <dd className="font-mono text-2xl font-bold tabular-nums">
                {percent === null ? (
                  <span style={dim}>{NO_DATA}</span>
                ) : (
                  <span style={{ color: uptimeColor(percent) }}>{formatUptime(percent)}</span>
                )}
              </dd>
              <dd className="text-sm" style={dim}>
                {drops(r.incidents)}
                {r.days < total ? `, ${r.days} de ${total} dias medidos` : ', mês inteiro medido'}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="text-sm leading-relaxed" style={dim}>
        Parcela das medições de {monthName(report.month)} em que a API respondeu; lenta conta como
        no ar. Queda é a API fora em duas medições seguidas.
      </p>
      {children}
    </section>
  );
}
