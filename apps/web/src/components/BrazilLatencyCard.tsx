import type { UF } from '@monitor-sefaz/catalog';
import type { BrazilLatencyDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { brazilLatencyRows } from '../lib/brazilLatency.js';
import { DOC_LABEL, formatLatency, ofUf } from '../lib/labels.js';
import { formatTime } from '../lib/time.js';

function Ms({ ms, empty }: { ms: number | null; empty: string }) {
  if (ms === null) return <span style={{ color: 'var(--text-dim)' }}>{empty}</span>;
  const { value, unit } = formatLatency(ms);
  return (
    <span className="font-mono font-semibold tabular-nums">
      {value}
      <span className="ml-0.5 text-xs font-normal" style={{ color: 'var(--text-dim)' }}>
        {unit}
      </span>
    </span>
  );
}

/**
 * Latência de cada servidor da UF medida de São Paulo, ao lado da medida da
 * coleta (nos EUA). Some quando o Worker não mediu nenhum servidor da UF ou a
 * medida ficou velha.
 */
export function BrazilLatencyCard({
  uf,
  services,
  file,
  now,
}: {
  uf: UF;
  services: readonly ServiceStatusDTO[];
  file: BrazilLatencyDTO | null | undefined;
  now?: number;
}) {
  const rows = brazilLatencyRows(file, services, now);
  if (!file || rows.length === 0) return null;
  return (
    <section
      className="rounded-xl border p-4 sm:p-5"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <h2 className="text-base font-semibold">Latência medida do Brasil {ofUf(uf)}</h2>
      <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Tempo até a primeira resposta do servidor de autorização, medido a partir de São Paulo, ao
        lado da medida da coleta, que roda fora do Brasil.
      </p>
      <table className="mt-3 w-full text-left text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wide" style={{ color: 'var(--text-dim)' }}>
            <th scope="col" className="pb-2 pr-4 font-semibold">
              Documento
            </th>
            <th scope="col" className="pb-2 pr-4 text-right font-semibold">
              De São Paulo
            </th>
            <th scope="col" className="pb-2 text-right font-semibold">
              Da coleta
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.serviceId} className="border-t">
              <th scope="row" className="py-2 pr-4 font-semibold">
                {DOC_LABEL[row.document] ?? row.document}
              </th>
              <td className="py-2 pr-4 text-right">
                <Ms ms={row.fromBrazilMs} empty="sem resposta" />
              </td>
              <td className="py-2 text-right">
                <Ms ms={row.fromCollectorMs} empty="—" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Medido às {formatTime(Date.parse(file.measuredAt))} (horário de Brasília)
        {file.colo ? `, pelo datacenter ${file.colo} da Cloudflare` : ''}. "Sem resposta" quer dizer
        que o servidor não respondeu à conexão de teste a tempo, em geral por bloquear os endereços
        da Cloudflare; não indica que a SEFAZ esteja fora do ar.
      </p>
    </section>
  );
}
