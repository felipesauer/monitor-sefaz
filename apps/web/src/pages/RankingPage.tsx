import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { DocumentType } from '@monitor-sefaz/catalog';
import { useIncidentArchive, useUptimeDaily } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi } from '../components/Kpi.js';
import { Footer } from '../components/Footer.js';
import { DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { formatMonth, formatUptime, uptimeColor } from '../lib/monthlyReport.js';
import { buildRanking, type UptimeCell } from '../lib/ranking.js';
import { incidentsFromArchive, incidentStatsByUf, type UfIncidentStats } from '../lib/incidents.js';
import { INCIDENTS } from '../lib/pages.js';
import { formatDuration } from '../lib/time.js';
import { uptimeDay } from '@monitor-sefaz/contracts/lite';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };

/** Colunas por documento: os quatro que quase toda empresa emite. A nota geral soma todos. */
const COLUMNS: readonly string[] = [
  DocumentType.NFe,
  DocumentType.NFCe,
  DocumentType.CTe,
  DocumentType.MDFe,
];

function Uptime({ value }: { value: UptimeCell | null }) {
  if (!value) return <span style={dim}>—</span>;
  return (
    <span
      style={{ color: uptimeColor(value.percent) }}
      title={`${value.days} dia(s) com leitura no mês`}
    >
      {formatUptime(value.percent)}
    </span>
  );
}

function Outages({ stats, covered }: { stats: UfIncidentStats | undefined; covered: boolean }) {
  if (!covered) return <span style={dim}>—</span>;
  return <>{stats?.count ?? 0}</>;
}

function Recovery({ stats, covered }: { stats: UfIncidentStats | undefined; covered: boolean }) {
  if (!covered || !stats || stats.meanRecoveryMs === null) return <span style={dim}>—</span>;
  return <>{formatDuration(stats.meanRecoveryMs)}</>;
}

/**
 * Aba de disponibilidade: o ranking das UFs no mês, da mais disponível para a
 * menos, no geral e nos documentos principais. Sai do mesmo arquivo do
 * relatório mensal de cada UF (`uptime-daily.json`).
 */
export function RankingPage() {
  const { toggle } = useTheme();
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const [month, setMonth] = useState<string | undefined>(undefined);
  const daily = useUptimeDaily();
  const ranking = daily.data ? buildRanking(daily.data, DOCUMENTS, month) : null;
  // As linhas vêm da mais para a menos disponível.
  const best = ranking?.rows[0];
  const worst = ranking && ranking.rows.length > 1 ? ranking.rows.at(-1) : undefined;
  const average = ranking?.rows.length
    ? ranking.rows.reduce((sum, r) => sum + r.overall.percent, 0) / ranking.rows.length
    : 0;
  const archive = useIncidentArchive();
  const incidents = useMemo(
    () => (archive.data ? incidentsFromArchive(archive.data) : []),
    [archive.data]
  );
  // O arquivo de ocorrências começou depois do relatório: só conta os meses que ele cobre.
  const archiveSince = archive.data ? Date.parse(archive.data.since) : 0;
  const archiveMonth = archiveSince > 0 ? uptimeDay(archiveSince).slice(0, 7) : null;
  const covered = !!(ranking?.month && archiveMonth && ranking.month >= archiveMonth);
  const outages =
    covered && ranking?.month ? incidentStatsByUf(incidents, ranking.month, DOCUMENTS) : new Map();

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header
        homeHref={pageHref(HOME)}
        currentTab="ranking"
        onToggleTheme={toggle}
        refreshLabel={paused ? 'Atualização pausada' : 'Atualização automática'}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
        onRefresh={() => void queryClient.invalidateQueries()}
      />

      <PageHero
        eyebrow="Disponibilidade"
        title="Disponibilidade da SEFAZ por estado"
        width="max-w-5xl"
        intro={
          <>
            Quanto tempo os webservices de cada UF ficaram no ar no mês, medido de 5 em 5 minutos. A
            UF mais disponível vem primeiro.
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Mês" small>
            {ranking?.month ? formatMonth(ranking.month) : '—'}
          </Kpi>
          <Kpi label="Média dos estados">{best ? formatUptime(average) : '—'}</Kpi>
          <Kpi label="Mais disponível" small>
            {best ? `${UF_NAME[best.uf] ?? best.uf} (${formatUptime(best.overall.percent)})` : '—'}
          </Kpi>
          <Kpi label="Menos disponível" small>
            {worst
              ? `${UF_NAME[worst.uf] ?? worst.uf} (${formatUptime(worst.overall.percent)})`
              : '—'}
          </Kpi>
        </dl>
      </PageHero>

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <section className="rounded-2xl border p-5 sm:p-6" style={card}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Trophy className="h-4 w-4" style={{ color: 'var(--link)' }} />
              {ranking?.month ? `Ranking de ${formatMonth(ranking.month)}` : 'Ranking do mês'}
            </h2>
            {ranking && ranking.months.length > 1 && (
              <div role="group" aria-label="Mês do ranking" className="flex flex-wrap gap-1">
                {ranking.months.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === ranking.month}
                    onClick={() => setMonth(m)}
                    className="rounded-md border px-2 py-1 text-xs font-semibold"
                    style={{
                      borderColor: m === ranking.month ? 'var(--accent)' : 'var(--border)',
                      color: m === ranking.month ? 'var(--text)' : 'var(--text-dim)',
                    }}
                  >
                    {formatMonth(m)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {daily.isLoading && (
            <p className="text-sm" style={dim} aria-busy="true">
              Carregando a disponibilidade…
            </p>
          )}
          {ranking && ranking.rows.length === 0 && (
            <p className="text-sm" style={dim}>
              Ainda não há leituras suficientes. O ranking aparece depois das primeiras coletas.
            </p>
          )}
          {ranking && ranking.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="text-xs uppercase tracking-wide" style={dim}>
                    <th scope="col" className="pb-2 pr-3 font-semibold">
                      #
                    </th>
                    <th scope="col" className="pb-2 pr-4 font-semibold">
                      UF
                    </th>
                    <th scope="col" className="pb-2 pr-4 text-right font-semibold">
                      Geral
                    </th>
                    {COLUMNS.map((document) => (
                      <th key={document} scope="col" className="pb-2 pr-4 text-right font-semibold">
                        {DOC_LABEL[document] ?? document}
                      </th>
                    ))}
                    <th scope="col" className="pb-2 pr-4 text-right font-semibold">
                      Quedas
                    </th>
                    <th
                      scope="col"
                      className="pb-2 pr-4 text-right font-semibold"
                      title="Tempo médio até o serviço voltar, nas quedas que já terminaram"
                    >
                      Volta em
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.rows.map((row, i) => (
                    <tr key={row.uf} className="border-t">
                      <td className="py-2 pr-3" style={dim}>
                        {i + 1}º
                      </td>
                      <th scope="row" className="py-2 pr-4 font-medium">
                        <a
                          href={pageHref({ kind: 'uf', uf: row.uf })}
                          className="hover:underline"
                          style={{ color: 'var(--link)' }}
                          title={UF_NAME[row.uf]}
                        >
                          SEFAZ-{row.uf}
                        </a>
                      </th>
                      <td className="py-2 pr-4 text-right font-semibold">
                        <Uptime value={row.overall} />
                      </td>
                      {COLUMNS.map((document) => (
                        <td key={document} className="py-2 pr-4 text-right">
                          <Uptime value={row.documents[document] ?? null} />
                        </td>
                      ))}
                      <td className="py-2 pr-4 text-right">
                        <Outages stats={outages.get(row.uf)} covered={covered} />
                      </td>
                      <td className="whitespace-nowrap py-2 pr-4 text-right">
                        <Recovery stats={outages.get(row.uf)} covered={covered} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed" style={dim}>
            Parcela das leituras em que o serviço estava no ar (contingência conta como no ar), no
            horário de Brasília. A nota geral soma todos os documentos medidos na UF, inclusive
            DC-e, BP-e, NFCom e NF3e. Leituras sem dados da fonte não entram na conta. Numa queda de
            autorizador compartilhado, como o SVRS, todas as UFs que ele atende perdem juntas.
          </p>
          <p className="mt-2 text-xs leading-relaxed" style={dim}>
            Quedas: quantas vezes algum webservice da UF ficou fora do ar ou instável no mês. Volta
            em: o tempo médio até voltar. As duas colunas saem do{' '}
            <a href={pageHref(INCIDENTS)} className="underline" style={{ color: 'var(--link)' }}>
              arquivo de ocorrências
            </a>
            , que começou a ser gravado em dezembro de 2026; antes dele aparecem como —.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
