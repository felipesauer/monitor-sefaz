import type { UF } from '@monitor-sefaz/catalog';
import type { BrazilLatencyDTO, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { useState } from 'react';
import {
  brazilHistoryPoints,
  brazilLatencyRows,
  coversAny,
  isBrazilLatencyStale,
  type BrazilLatencyRow,
} from '../lib/brazilLatency.js';
import { LatencyChart } from './LatencyChart.js';
import { DOC_LABEL, formatLatency, ofUf, NO_DATA } from '../lib/labels.js';
import { formatDay, formatTime } from '../lib/time.js';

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
 * As últimas 24 h de São Paulo, um documento por vez: os botões escolhem qual.
 * Some quando nenhum documento da UF tem série no arquivo.
 */
function BrazilHistory({
  file,
  rows,
}: {
  file: BrazilLatencyDTO;
  rows: readonly BrazilLatencyRow[];
}) {
  const withData = rows
    .map((row) => ({ row, points: brazilHistoryPoints(file, row.serviceId) }))
    .filter(({ points }) => points.length >= 2);
  const [picked, setPicked] = useState<string | null>(null);
  if (withData.length === 0) return null;
  const current = withData.find(({ row }) => row.serviceId === picked) ?? withData[0]!;
  const label = (row: BrazilLatencyRow) => DOC_LABEL[row.document] ?? row.document;
  return (
    <div className="mt-4 border-t pt-4">
      <h3 className="text-sm font-semibold">Últimas 24 horas, de São Paulo</h3>
      <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Mediana de cada 15 minutos. Um trecho sem linha é um período em que o servidor não respondeu
        ao teste ou a medida não chegou.
      </p>
      {withData.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Documento do gráfico">
          {withData.map(({ row }) => {
            const active = row.serviceId === current.row.serviceId;
            return (
              <button
                key={row.serviceId}
                type="button"
                aria-pressed={active}
                onClick={() => setPicked(row.serviceId)}
                className="min-h-8 rounded-lg border px-2.5 py-1 text-xs font-semibold"
                style={
                  active
                    ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' }
                    : { background: 'var(--surface)', borderColor: 'var(--border)' }
                }
              >
                {label(row)}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-3">
        <LatencyChart points={current.points} />
      </div>
    </div>
  );
}

/**
 * Latência de cada servidor da UF medida de São Paulo, ao lado da medida da
 * coleta (nos EUA). Some quando o Worker não mede nenhum servidor da UF; com a
 * medida velha (a sonda parou), diz desde quando em vez de mostrar números antigos.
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
  if (!file || !coversAny(file, services, uf)) return null;
  if (isBrazilLatencyStale(file, now)) {
    const at = Date.parse(file.measuredAt);
    return (
      <section
        className="rounded-2xl border p-5 sm:p-6"
        style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
      >
        <h2 className="text-lg font-semibold">Latência medida do Brasil {ofUf(uf)}</h2>
        <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
          A medida feita de São Paulo parou de chegar
          {Number.isFinite(at) ? `: a última é de ${formatDay(at)}, ${formatTime(at)}` : ''}{' '}
          (horário de Brasília). Os números voltam quando o servidor de teste responder de novo; o
          status dos serviços continua sendo coletado normalmente.
        </p>
      </section>
    );
  }
  const rows = brazilLatencyRows(file, services, now, uf);
  if (rows.length === 0) return null;
  return (
    <section
      className="rounded-2xl border p-5 sm:p-6"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <h2 className="text-lg font-semibold">Latência medida do Brasil {ofUf(uf)}</h2>
      <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Tempo até a primeira resposta do servidor de autorização, medido a partir de São Paulo (é o
        número dos cards), ao lado da medida da coleta, que roda fora do Brasil.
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
                {row.noStatus && (
                  <span className="ml-1 text-xs font-normal" style={{ color: 'var(--text-dim)' }}>
                    (sem leitura de status)
                  </span>
                )}
              </th>
              <td className="py-2 pr-4 text-right">
                <Ms ms={row.fromBrazilMs} empty="sem resposta" />
                {row.estimated && row.globalping && row.fromBrazilMs !== null && (
                  <span
                    className="ml-1 text-xs"
                    style={{ color: 'var(--text-dim)' }}
                    title="O servidor pede certificado de cliente e não deixa testar o TLS; uma sonda Globalping no Brasil mediu a conexão TCP, e o número vem dela, na proporção dos outros servidores."
                  >
                    (estimado, Globalping)
                  </span>
                )}
                {row.estimated && !row.globalping && row.fromBrazilMs !== null && (
                  <span
                    className="ml-1 text-xs"
                    style={{ color: 'var(--text-dim)' }}
                    title="O servidor aceita a conexão de São Paulo mas não responde ao teste de TLS; o número vem do tempo da conexão."
                  >
                    (estimado)
                  </span>
                )}
                {row.globalping && !row.estimated && row.fromBrazilMs !== null && (
                  <span
                    className="ml-1 text-xs"
                    style={{ color: 'var(--text-dim)' }}
                    title="O servidor recusa a Cloudflare; o número vem de uma sonda da rede Globalping no Brasil, com a conexão e o TLS completos."
                  >
                    (Globalping)
                  </span>
                )}
              </td>
              <td className="py-2 text-right">
                <Ms ms={row.fromCollectorMs} empty={NO_DATA} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--text-dim)' }}>
        Medido às {formatTime(Date.parse(file.measuredAt))} (horário de Brasília)
        {file.colo ? `, pelo datacenter ${file.colo} da Cloudflare` : ''}. "Sem resposta" quer dizer
        que o servidor não respondeu à conexão de teste a tempo, em geral por bloquear os endereços
        da Cloudflare; não indica que a SEFAZ esteja fora do ar. "Estimado" quer dizer que o
        servidor aceitou a conexão mas não respondeu ao teste, e o número vem do tempo da conexão,
        na proporção dos outros servidores. "Globalping" quer dizer que o servidor recusa a
        Cloudflare e foi medido por uma sonda da rede aberta Globalping no Brasil, da conexão ao fim
        do TLS, um pouco acima da medida do Worker; nos que pedem certificado de cliente, a sonda
        mede só a conexão, e o número sai estimado por ela. Nos documentos sem leitura de status, a
        resposta mostra que o servidor está acessível, não que esteja autorizando notas.
      </p>
      <BrazilHistory file={file} rows={rows} />
    </section>
  );
}
