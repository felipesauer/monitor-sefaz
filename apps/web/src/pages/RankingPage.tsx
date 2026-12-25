import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { DocumentType } from '@monitor-sefaz/catalog';
import { useIncidentArchive, useUptimeDaily } from '../hooks/useStatus.js';
import { IncidentHoursCard } from '../components/IncidentHoursCard.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi, KpiStrip, MiniLine, toneColor } from '../components/Kpi.js';
import { Footer } from '../components/Footer.js';
import { DOC_LABEL, UF_NAME, NO_DATA } from '../lib/labels.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { formatMonth, formatUptime, uptimeColor } from '../lib/monthlyReport.js';
import {
  ALL_TIED,
  buildRanking,
  rankExtremes,
  tiedLabel,
  uptimeBarFloor,
  type RankingRow,
  type UptimeCell,
} from '../lib/ranking.js';
import { incidentsFromArchive, incidentStatsByUf, type UfIncidentStats } from '../lib/incidents.js';
import { archiveCoversMonth } from '../lib/incidentArchive.js';
import { INCIDENTS } from '../lib/pages.js';
import { formatDuration } from '../lib/time.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { missingFileText } from '../lib/selfHost.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { UptimeMap } from '../components/UptimeMap.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const PP = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const dim = { color: 'var(--text-dim)' };

/** Colunas por documento: os quatro que quase toda empresa emite. A nota geral soma todos. */
const COLUMNS: readonly string[] = [
  DocumentType.NFe,
  DocumentType.NFCe,
  DocumentType.CTe,
  DocumentType.MDFe,
];

function Uptime({ value }: { value: UptimeCell | null }) {
  if (!value) return <span style={dim}>{NO_DATA}</span>;
  return (
    <span
      style={{ color: uptimeColor(value.percent) }}
      title={`${value.days} ${value.days === 1 ? 'dia' : 'dias'} com leitura no mês`}
    >
      {formatUptime(value.percent)}
    </span>
  );
}

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

/** Ouro, prata e bronze para os três primeiros; o resto num cinza neutro. */
function Position({ n }: { n: number }) {
  const medal =
    n === 1
      ? 'var(--slow)'
      : n === 2
        ? 'var(--text-dim)'
        : n === 3
          ? 'color-mix(in srgb, var(--slow) 50%, var(--down))'
          : null;
  return (
    <span
      className="inline-flex h-7 w-7 items-center justify-center rounded-lg font-mono text-[13px] font-bold"
      style={{
        background: medal ? `color-mix(in srgb, ${medal} 18%, var(--surface))` : 'var(--surface-2)',
        color: medal ? `color-mix(in oklab, ${medal} 50%, var(--text))` : 'var(--text-dim)',
      }}
    >
      {n}
    </span>
  );
}

/** Um quadradinho por dia do mês, na cor da parcela no ar. */
function MonthDays({ days }: { days: RankingRow['perDay'] }) {
  const bad = days.filter((d) => d.ratio !== null && d.ratio < 1).length;
  return (
    <span
      className="color-mark flex h-[18px] w-[170px] gap-[2px]"
      role="img"
      aria-label={
        bad === 0 ? 'Nenhum dia com queda' : `${bad} ${bad === 1 ? 'dia' : 'dias'} com queda`
      }
    >
      {days.map(({ day, ratio }) => (
        <span
          key={day}
          className="min-w-0 flex-1 rounded-[2px]"
          title={`${day.slice(8)}/${day.slice(5, 7)} · ${ratio === null ? 'sem leitura' : `${formatUptime(ratio * 100)} no ar`}`}
          style={{
            background:
              ratio === null
                ? 'var(--surface-2)'
                : ratio >= 1
                  ? 'var(--ok)'
                  : ratio >= 0.99
                    ? 'var(--slow)'
                    : 'var(--down)',
          }}
        />
      ))}
    </span>
  );
}

function Outages({ stats, covered }: { stats: UfIncidentStats | undefined; covered: boolean }) {
  if (!covered) return <span style={dim}>{NO_DATA}</span>;
  return <>{stats?.count ?? 0}</>;
}

function Recovery({ stats, covered }: { stats: UfIncidentStats | undefined; covered: boolean }) {
  if (!covered || !stats || stats.meanRecoveryMs === null)
    return <span style={dim}>{NO_DATA}</span>;
  return <>{formatDuration(stats.meanRecoveryMs)}</>;
}

/**
 * Aba de disponibilidade: o ranking das UFs no mês, da mais disponível para a
 * menos, no geral e nos documentos principais. Sai do mesmo arquivo do
 * relatório mensal de cada UF (`uptime-daily.json`).
 */
export function RankingPage() {
  const { toggle } = useTheme();
  const [month, setMonth] = useState<string | undefined>(undefined);
  const daily = useUptimeDaily();
  const rankingLoading = !daily.data && !daily.isError;
  const ranking = daily.data ? buildRanking(daily.data, DOCUMENTS, month) : null;
  const { best, worst } = rankExtremes(ranking?.rows ?? [], (row) => row.overall.percent);
  const average = ranking?.rows.length
    ? ranking.rows.reduce((sum, r) => sum + r.overall.percent, 0) / ranking.rows.length
    : 0;
  const archive = useIncidentArchive();
  const incidents = useMemo(
    () => (archive.data ? incidentsFromArchive(archive.data) : []),
    [archive.data]
  );
  const archiveSince = archive.data ? Date.parse(archive.data.since) : 0;
  const covered = !!ranking?.month && archiveCoversMonth(archive.data, ranking.month);
  const outages: Map<string, UfIncidentStats> =
    covered && ranking?.month && archive.data
      ? incidentStatsByUf(archive.data, ranking.month, DOCUMENTS)
      : new Map();

  // Piso da cor do mapa: o pior estado do mês, arredondado como nas barras.
  const mapFloor = uptimeBarFloor(ranking ? ranking.rows.map((row) => row.overall.percent) : []);
  const barFloor = uptimeBarFloor(
    ranking
      ? DOCUMENTS.flatMap((d) => {
          const v = ranking.byDocument[d];
          return v ? [v.percent] : [];
        })
      : []
  );

  // O contexto dos números: dias medidos, a média dia a dia e o mês anterior.
  const measuredDays = ranking
    ? Math.max(0, ...ranking.rows.map((r) => r.perDay.filter((d) => d.ratio !== null).length))
    : 0;
  const dailyAverage = useMemo(() => {
    if (!ranking || ranking.rows.length === 0) return [];
    const length = Math.max(...ranking.rows.map((r) => r.perDay.length));
    return Array.from({ length }, (_, i) => {
      const ratios = ranking.rows
        .map((r) => r.perDay[i]?.ratio)
        .filter((v): v is number => v != null);
      return ratios.length ? (ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100 : null;
    });
  }, [ranking]);
  const previousMonth =
    ranking?.month && daily.data
      ? ranking.months[ranking.months.indexOf(ranking.month) + 1]
      : undefined;
  const versusPrevious = useMemo(() => {
    if (!previousMonth || !daily.data || !ranking?.rows.length) return null;
    const prev = buildRanking(daily.data, DOCUMENTS, previousMonth);
    if (prev.rows.length === 0) return null;
    const prevAverage = prev.rows.reduce((sum, r) => sum + r.overall.percent, 0) / prev.rows.length;
    const diff = average - prevAverage;
    const name = formatMonth(previousMonth);
    if (Math.abs(diff) < 0.005) return { text: `igual a ${name}`, tone: 'neutral' as const };
    const amount = `${PP.format(Math.abs(diff))} ${Math.abs(diff) >= 2 ? 'pontos' : 'ponto'}`;
    return diff > 0
      ? { text: `${amount} acima de ${name}`, tone: 'ok' as const }
      : { text: `${amount} abaixo de ${name}`, tone: 'bad' as const };
  }, [previousMonth, daily.data, ranking, average]);
  const ufName = (rows: readonly RankingRow[]): string => {
    const [row] = rows;
    if (!row) return NO_DATA;
    return rows.length > 1 ? tiedLabel(rows.length) : (UF_NAME[row.uf] ?? row.uf);
  };
  const ufContext = (rows: readonly RankingRow[]): string => {
    const [row] = rows;
    if (!row) return '';
    const percent = formatUptime(row.overall.percent);
    // As quedas são de cada estado: num empate, fica só o número que eles dividem.
    if (!covered || rows.length > 1) return `${percent} no mês`;
    const n = outages.get(row.uf)?.count ?? 0;
    return `${percent}, ${n === 0 ? 'nenhuma queda' : n === 1 ? '1 queda' : `${n} quedas`}`;
  };

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="ranking" onToggleTheme={toggle} />

      <PageHero
        eyebrow="Disponibilidade"
        title="Disponibilidade da SEFAZ por estado"
        width="max-w-7xl"
        intro={
          <>
            Quanto tempo os webservices de cada UF ficaram no ar no mês, medido de 5 em 5 minutos. A
            UF mais disponível vem primeiro.
          </>
        }
      >
        <KpiStrip>
          <Kpi
            label="Mês"
            small
            loading={rankingLoading}
            context={
              daily.data && (
                <span>
                  {measuredDays > 0
                    ? `${measuredDays} ${measuredDays === 1 ? 'dia medido' : 'dias medidos'}`
                    : 'Sem leitura no mês'}
                </span>
              )
            }
          >
            {ranking?.month ? formatMonth(ranking.month) : NO_DATA}
          </Kpi>
          <Kpi
            label="Média dos estados"
            loading={rankingLoading}
            context={
              <>
                <MiniLine values={dailyAverage} label="Média dos estados dia a dia no mês" />
                {versusPrevious && (
                  <span
                    style={
                      versusPrevious.tone === 'neutral'
                        ? undefined
                        : { color: toneColor(versusPrevious.tone) }
                    }
                  >
                    {versusPrevious.text}
                  </span>
                )}
              </>
            }
          >
            {best.length > 0 ? formatUptime(average) : NO_DATA}
          </Kpi>
          <Kpi
            label="Mais disponível"
            small
            text
            loading={rankingLoading}
            context={<span>{ufContext(best)}</span>}
          >
            {ufName(best)}
          </Kpi>
          <Kpi
            label="Menos disponível"
            small
            text
            loading={rankingLoading}
            context={<span>{ufContext(worst)}</span>}
          >
            {worst.length === 0 && best.length > 1 ? ALL_TIED : ufName(worst)}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6"
      >
        <section className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6" style={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">
              {ranking?.month ? `Ranking de ${formatMonth(ranking.month)}` : 'Ranking do mês'}
            </h2>
            {ranking && ranking.months.length > 1 && (
              <div
                role="group"
                aria-label="Mês do ranking"
                className="flex flex-wrap gap-1 rounded-[9px] p-[3px]"
                style={{ background: 'var(--surface-2)' }}
              >
                {[...ranking.months].reverse().map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === ranking.month}
                    onClick={() => setMonth(m)}
                    className="rounded-[7px] px-3 py-1.5 text-[13px] font-semibold"
                    style={
                      m === ranking.month
                        ? {
                            background: 'var(--surface)',
                            color: 'var(--text)',
                            boxShadow: 'var(--shadow)',
                          }
                        : { color: 'var(--text-dim)' }
                    }
                  >
                    {formatMonth(m)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {daily.isLoading && <SkeletonLines lines={4} label="Carregando a disponibilidade…" />}
          <LoadNotice query={daily} what="a disponibilidade do mês" />
          {ranking && ranking.rows.length === 0 && (
            <p className="text-sm" style={dim}>
              {missingFileText(
                'A disponibilidade do mês não está disponível',
                'Ainda não há leituras suficientes. O ranking aparece depois das primeiras coletas.'
              )}
            </p>
          )}
          {ranking && ranking.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="text-xs font-bold uppercase tracking-wide" style={dim}>
                    <th scope="col" className="pb-2 pr-3">
                      #
                    </th>
                    <th
                      scope="col"
                      className="sticky left-0 bg-[var(--surface)] bg-clip-padding print:static pb-2 pr-4"
                    >
                      Estado
                    </th>
                    <th scope="col" className="hidden pb-2 pr-4 xl:table-cell">
                      Dias do mês
                    </th>
                    <th scope="col" className="pb-2 pr-4 text-right">
                      Geral
                    </th>
                    {COLUMNS.map((document) => (
                      <th key={document} scope="col" className="pb-2 pr-4 text-right normal-case">
                        {DOC_LABEL[document] ?? document}
                      </th>
                    ))}
                    <th scope="col" className="pb-2 pr-4 text-right">
                      Quedas
                    </th>
                    <th
                      scope="col"
                      className="pb-2 text-right"
                      title="Tempo médio até o serviço voltar, nas quedas que já terminaram"
                    >
                      Volta em
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.rows.map((row) => (
                    <tr key={row.uf} className="border-t">
                      <td className="py-2.5 pr-3">
                        <Position n={row.position} />
                      </td>
                      {/* Fixa ao rolar de lado. O `bg-clip-padding` deixa à mostra o fio entre as linhas. */}
                      <th
                        scope="row"
                        className="sticky left-0 bg-[var(--surface)] bg-clip-padding print:static py-2.5 pr-4 font-semibold"
                      >
                        <a
                          href={pageHref({ kind: 'uf', uf: row.uf })}
                          className="flex items-center gap-2.5 whitespace-nowrap hover:underline"
                          style={{ color: 'var(--text)' }}
                        >
                          <img
                            src={flagSrc(row.uf)}
                            alt=""
                            width={24}
                            height={17}
                            loading="lazy"
                            className="h-[17px] w-6 shrink-0 rounded-[3px] object-cover"
                            style={{ boxShadow: '0 0 0 1px var(--border)' }}
                          />
                          {/* No celular fica a sigla: o nome empurrava o número para fora da tela. */}
                          <span className="sr-only sm:not-sr-only">
                            {UF_NAME[row.uf] ?? row.uf}
                          </span>
                          <span className="font-mono text-xs font-normal" style={dim}>
                            {row.uf}
                          </span>
                        </a>
                      </th>
                      <td className="hidden py-2.5 pr-4 xl:table-cell">
                        <MonthDays days={row.perDay} />
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono font-bold">
                        <Uptime value={row.overall} />
                      </td>
                      {COLUMNS.map((document) => (
                        <td key={document} className="py-2.5 pr-4 text-right font-mono">
                          <Uptime value={row.documents[document] ?? null} />
                        </td>
                      ))}
                      <td className="py-2.5 pr-4 text-right font-mono">
                        <Outages stats={outages.get(row.uf)} covered={covered} />
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right">
                        <Recovery stats={outages.get(row.uf)} covered={covered} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs leading-relaxed" style={dim}>
            Parcela das leituras em que o serviço estava no ar (contingência conta como no ar), no
            horário de Brasília. A nota geral soma todos os documentos medidos na UF, inclusive
            DC-e, BP-e, NFCom e NF3e. Leituras sem dados da fonte não entram na conta. Numa queda de
            autorizador compartilhado, como o SVRS, todas as UFs que ele atende perdem juntas.
          </p>
          <p className="text-xs leading-relaxed" style={dim}>
            Quedas: quantas vezes algum webservice da UF ficou fora do ar ou instável no mês. Volta
            em: o tempo médio até voltar. As duas colunas saem do{' '}
            <a href={pageHref(INCIDENTS)} className="underline" style={{ color: 'var(--link)' }}>
              arquivo de ocorrências
            </a>
            , que começou em dezembro de 2026 e guarda 90 dias: o mês que não está inteiro nele
            aparece como n/d, menos o do começo.
          </p>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          {ranking && ranking.rows.length > 0 && (
            <section className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6" style={card}>
              <div>
                <h2 className="text-xl font-semibold">Disponibilidade no mapa</h2>
                <p className="mt-1 text-xs" style={dim}>
                  Cada estado pela parcela do mês em que ficou no ar. Clique para abrir a página
                  dele.
                </p>
              </div>
              <UptimeMap rows={ranking.rows} floor={mapFloor} />
            </section>
          )}

          {ranking && ranking.rows.length > 0 && (
            <section className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6" style={card}>
              <div>
                <h2 className="text-xl font-semibold">Por documento</h2>
                <p className="mt-1 text-xs" style={dim}>
                  Todos os estados somados no mês. A barra vai de {barFloor}% a 100%.
                </p>
              </div>
              <ul className="flex flex-col gap-3">
                {DOCUMENTS.map((document) => {
                  const value = ranking.byDocument[document];
                  const width = value
                    ? Math.max(
                        0,
                        Math.min(100, ((value.percent - barFloor) / (100 - barFloor)) * 100)
                      )
                    : 0;
                  return (
                    <li key={document} className="flex flex-col gap-1.5">
                      <span className="flex justify-between text-sm">
                        <span className="font-semibold">{DOC_LABEL[document] ?? document}</span>
                        <span className="font-mono font-bold">
                          <Uptime value={value ?? null} />
                        </span>
                      </span>
                      <span
                        className="color-mark flex h-1.5 overflow-hidden rounded-full"
                        style={{ background: 'var(--surface-2)' }}
                        aria-hidden
                      >
                        <span
                          className="rounded-full"
                          style={{
                            width: `${width}%`,
                            background:
                              value && value.percent >= 99.5
                                ? 'var(--ok)'
                                : value && value.percent >= 98
                                  ? 'var(--slow)'
                                  : 'var(--down)',
                          }}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {archive.data && archiveSince > 0 && (
          <IncidentHoursCard incidents={incidents} since={archiveSince} />
        )}

        <section
          id="como-medimos"
          className="flex scroll-mt-20 items-start gap-4 rounded-2xl border p-5 sm:p-6"
          style={card}
        >
          <Info className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--link)' }} aria-hidden />
          <div className="flex flex-col gap-2 text-sm leading-relaxed">
            <h2 className="text-xl font-semibold">Como medimos</h2>
            <p style={dim}>
              A cada 5 minutos a coleta lê o status que cada autorizador publica, sem certificado
              digital, e conta, por serviço e por dia, quantas leituras vieram e em quantas o
              serviço estava no ar. O ranking sai dessa conta no mês.
            </p>
            <a
              href="https://github.com/felipesauer/monitor-sefaz#como-obt%C3%A9m-os-dados"
              className="self-start font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
            >
              Ler como os dados são obtidos
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
