import { ArrowLeft, ArrowRight, Info, Rss } from 'lucide-react';
import { DocumentType } from '@monitor-sefaz/catalog';
import type {
  MonthlyReportDTO,
  MonthlyReportsFileDTO,
  UptimeCountDTO,
} from '@monitor-sefaz/contracts';
import { useMonthlyReports } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Footer } from '../components/Footer.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { collectedFileHref, isSelfHosted } from '../lib/selfHost.js';
import { LoadNotice, type LoadState } from '../components/LoadNotice.js';
import { NfseMonth } from '../components/NfseMonth.js';
import { STATE_META } from '../components/serviceState.js';
import { authorizerLabel, DOC_LABEL, NO_DATA, UF_NAME } from '../lib/labels.js';
import { HOME, pageHref, REPORTS, reportPage, INCIDENTS, NFSE, RANKING } from '../lib/pages.js';
import { formatUptime, uptimeColor } from '../lib/monthlyReport.js';
import { formatDate, formatDuration, formatTime } from '../lib/time.js';
import {
  coversWholeMonth,
  daysInMonth,
  findReport,
  incidentDurationMs,
  monthName,
  monthTitle,
  nextReport,
  REPORTS_FEED_PATH,
  reportExtremes,
  reportHeadline,
  reportNeighbors,
  shortDay,
  ufOrTie,
  uptimePercent,
} from '../lib/reports.js';
import { ALL_TIED, rankPositions } from '../lib/ranking.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
const link = { color: 'var(--link)' };
const COUNT = new Intl.NumberFormat('pt-BR');

/** As colunas por documento: os quatro que quase toda empresa emite. */
const COLUMNS: readonly string[] = [
  DocumentType.NFe,
  DocumentType.NFCe,
  DocumentType.CTe,
  DocumentType.MDFe,
];

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

function Uptime({ count }: { count: UptimeCountDTO | undefined }) {
  const percent = count ? uptimePercent(count) : null;
  if (percent === null) return <span style={dim}>{NO_DATA}</span>;
  return <span style={{ color: uptimeColor(percent) }}>{formatUptime(percent)}</span>;
}

function incidentWord(n: number): string {
  return n === 1 ? 'ocorrência' : 'ocorrências';
}

/**
 * Relatórios mensais: sem `month`, o índice com todos os meses; com ele, a
 * página fixa do mês. O conteúdo é o retrato gravado pela coleta quando o mês
 * fechou (`monthly-reports.json`).
 */
export function ReportsPage({ month }: { month: string | null }) {
  const { toggle } = useTheme();
  const reports = useMonthlyReports();
  const file = reports.data ?? null;
  const loading = reports.isLoading;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} onToggleTheme={toggle} />
      {month === null ? (
        <ReportIndex file={file} loading={loading} query={reports} />
      ) : (
        <MonthReport month={month} file={file} loading={loading} query={reports} />
      )}
      <Footer />
    </div>
  );
}

function FeedLink() {
  return (
    <a
      href={collectedFileHref(REPORTS_FEED_PATH)}
      className="inline-flex items-center gap-1.5 self-start text-sm font-semibold hover:underline"
      style={link}
    >
      <Rss className="h-4 w-4" aria-hidden />
      Receber os relatórios por RSS
    </a>
  );
}

/** Numa instalação própria, quem monta os relatórios (a coleta do Actions) não roda. */
function NotInThisInstall() {
  return (
    <section className="rounded-2xl border p-5 sm:p-6" style={card}>
      <p className="text-sm" style={dim}>
        Os relatórios mensais não estão disponíveis nesta instalação do monitor.
      </p>
    </section>
  );
}

function ReportIndex({
  file,
  loading,
  query,
}: {
  file: MonthlyReportsFileDTO | null;
  loading: boolean;
  query: LoadState;
}) {
  const months = file ? [...file.months].sort((a, b) => b.month.localeCompare(a.month)) : [];
  const latest = months[0];
  const latestPercent = latest ? uptimePercent(latest.uptime) : null;
  const next = nextReport(Date.now());
  return (
    <>
      <PageHero
        eyebrow="Relatórios mensais"
        title="Relatórios mensais da SEFAZ"
        intro={
          <>
            Um relatório por mês, gravado no dia 1º do mês seguinte e que não muda depois: quanto
            tempo a SEFAZ de cada estado ficou no ar, por documento, e as ocorrências mais longas.
          </>
        }
      >
        {/* Sem relatório ainda, a faixa só teria "n/d": o aviso abaixo diz quando sai o primeiro. */}
        {(loading || months.length > 0) && (
          <KpiStrip>
            <Kpi label="Último relatório" small text loading={loading}>
              {latest ? monthTitle(latest.month) : NO_DATA}
            </Kpi>
            <Kpi
              label="No ar no último mês"
              loading={loading}
              context={latest && <span>média de todas as leituras</span>}
            >
              {latestPercent !== null ? formatUptime(latestPercent) : NO_DATA}
            </Kpi>
            <Kpi label="Ocorrências no último mês" loading={loading}>
              {latest ? COUNT.format(latest.incidentCount) : NO_DATA}
            </Kpi>
            <Kpi label="Meses publicados" loading={loading}>
              {file ? COUNT.format(months.length) : NO_DATA}
            </Kpi>
          </KpiStrip>
        )}
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6"
      >
        {loading && <SkeletonLines lines={4} label="Carregando os relatórios…" />}
        <LoadNotice query={query} what="os relatórios" />
        {!loading && !query.isError && !file && isSelfHosted() && <NotInThisInstall />}
        {!loading && !query.isError && months.length === 0 && (file || !isSelfHosted()) && (
          <section className="rounded-2xl border p-5 sm:p-6" style={card}>
            <p className="text-sm" style={dim}>
              Ainda não há relatório publicado. O primeiro, de {monthName(next.month)}, sai em{' '}
              {next.publishOn}, assim que o mês fechar. Enquanto isso, a{' '}
              <a href={pageHref(RANKING)} className="font-semibold hover:underline" style={link}>
                disponibilidade do mês em andamento
              </a>{' '}
              está na aba Disponibilidade.
            </p>
          </section>
        )}
        {months.length > 0 && (
          <section aria-labelledby="meses" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="meses" className="text-xl font-semibold">
                Meses
              </h2>
              <FeedLink />
            </div>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {months.map((r) => (
                <li key={r.month}>
                  <MonthCard report={r} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <HowItWorks />
      </main>
    </>
  );
}

/** O nome do estado sozinho no lugar, ou quantos empataram nele. */
function extremeName(rows: MonthlyReportDTO['ufs']): string {
  if (rows.length === 0) return NO_DATA;
  if (rows.length > 1) return ufOrTie(rows);
  return UF_NAME[rows[0]!.uf] ?? rows[0]!.uf;
}

function MonthCard({ report }: { report: MonthlyReportDTO }) {
  const percent = uptimePercent(report.uptime);
  const { best, worst } = reportExtremes(report);
  return (
    <a
      href={pageHref(reportPage(report.month))}
      className="flex h-full flex-col gap-3 rounded-2xl border p-5 transition-shadow hover:shadow-lg"
      style={{ ...card, color: 'var(--text)' }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-semibold">{monthTitle(report.month)}</h3>
        <span className="font-mono text-lg font-bold tabular-nums">
          {percent !== null ? (
            <span style={{ color: uptimeColor(percent) }}>{formatUptime(percent)}</span>
          ) : (
            NO_DATA
          )}
        </span>
      </div>
      <p className="text-sm" style={dim}>
        {COUNT.format(report.incidentCount)} {incidentWord(report.incidentCount)}
        {worst.length > 0
          ? ` · mais disponível: ${ufOrTie(best)} · menos: ${ufOrTie(worst)}`
          : best.length > 1
            ? ' · todos os estados empatados'
            : ''}
      </p>
      <p className="mt-auto text-xs" style={dim}>
        {coversWholeMonth(report)
          ? 'Mês inteiro medido'
          : `Medido de ${shortDay(report.firstDay)} a ${shortDay(report.lastDay)} (${report.days} de ${daysInMonth(report.month)} dias)`}
      </p>
    </a>
  );
}

function MonthReport({
  month,
  file,
  loading,
  query,
}: {
  month: string;
  file: MonthlyReportsFileDTO | null;
  loading: boolean;
  query: LoadState;
}) {
  const report = findReport(file, month);
  const percent = report ? uptimePercent(report.uptime) : null;
  const { best, worst } = report ? reportExtremes(report) : { best: [], worst: [] };
  const neighbors = file ? reportNeighbors(file, month) : { previous: null, next: null };
  const title = `Relatório de ${monthName(month)}`;
  return (
    <>
      <PageHero
        eyebrow="Relatórios mensais"
        title={title}
        intro={
          report ? (
            reportHeadline(report)
          ) : (
            <>Quanto tempo a SEFAZ de cada estado ficou no ar em {monthName(month)}.</>
          )
        }
      >
        <KpiStrip>
          <Kpi
            label="No ar no mês"
            loading={loading}
            context={
              report && (
                <span>
                  {coversWholeMonth(report)
                    ? 'mês inteiro medido'
                    : `${report.days} de ${daysInMonth(month)} dias medidos`}
                </span>
              )
            }
          >
            {percent !== null ? formatUptime(percent) : NO_DATA}
          </Kpi>
          <Kpi label="Ocorrências" loading={loading}>
            {report ? COUNT.format(report.incidentCount) : NO_DATA}
          </Kpi>
          <Kpi
            label="Mais disponível"
            small
            text
            loading={loading}
            context={best[0] && <Uptime count={best[0].uptime} />}
          >
            {extremeName(best)}
          </Kpi>
          <Kpi
            label="Menos disponível"
            small
            text
            loading={loading}
            context={worst[0] && <Uptime count={worst[0].uptime} />}
          >
            {worst.length === 0 && best.length > 1 ? ALL_TIED : extremeName(worst)}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6"
      >
        {loading && <SkeletonLines lines={6} label="Carregando o relatório…" />}
        <LoadNotice query={query} what="o relatório" />
        {!loading && !query.isError && !file && isSelfHosted() && <NotInThisInstall />}
        {!loading && !query.isError && !report && (file || !isSelfHosted()) && (
          <section className="rounded-2xl border p-5 sm:p-6" style={card}>
            <p className="text-sm" style={dim}>
              Não há relatório de {monthName(month)}. O relatório de cada mês sai no dia 1º do mês
              seguinte.{' '}
              <a href={pageHref(REPORTS)} className="font-semibold hover:underline" style={link}>
                Ver os meses publicados
              </a>
              .
            </p>
          </section>
        )}
        {report && (
          <>
            {!coversWholeMonth(report) && (
              <p className="text-sm" style={dim}>
                O monitoramento cobriu de {shortDay(report.firstDay)} a {shortDay(report.lastDay)}:{' '}
                {report.days} de {daysInMonth(month)} dias. Os números valem para esse período.
              </p>
            )}
            <DocumentsSection report={report} />
            <UfTable report={report} />
            <LongestIncidents report={report} />
            <NfseMonth report={report} id="nfse" title="NFS-e Nacional">
              <a
                href={pageHref(NFSE)}
                className="self-start font-semibold hover:underline"
                style={link}
              >
                A NFS-e Nacional agora
              </a>
            </NfseMonth>
          </>
        )}
        <nav
          aria-label="Outros meses"
          className="flex flex-wrap items-center justify-between gap-3 text-sm font-semibold"
        >
          {neighbors.previous ? (
            <a
              href={pageHref(reportPage(neighbors.previous))}
              className="inline-flex items-center gap-1.5 hover:underline"
              style={link}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {monthTitle(neighbors.previous)}
            </a>
          ) : (
            <a href={pageHref(REPORTS)} className="hover:underline" style={link}>
              Todos os meses
            </a>
          )}
          {neighbors.next && (
            <a
              href={pageHref(reportPage(neighbors.next))}
              className="inline-flex items-center gap-1.5 hover:underline"
              style={link}
            >
              {monthTitle(neighbors.next)}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </a>
          )}
        </nav>
        <HowItWorks report={report} />
      </main>
    </>
  );
}

function DocumentsSection({ report }: { report: MonthlyReportDTO }) {
  const docs = Object.entries(report.documents)
    .map(([document, count]) => ({ document, count, percent: uptimePercent(count) }))
    .filter((d) => d.percent !== null)
    .sort(
      (a, b) =>
        (COLUMNS.includes(a.document) ? 0 : 1) - (COLUMNS.includes(b.document) ? 0 : 1) ||
        (b.percent ?? 0) - (a.percent ?? 0)
    );
  return (
    <section aria-labelledby="por-documento" className="rounded-2xl border p-5 sm:p-6" style={card}>
      <h2 id="por-documento" className="mb-4 text-xl font-semibold">
        Por documento
      </h2>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {docs.map((d) => (
          <div key={d.document} className="flex flex-col gap-1">
            <dt className="text-xs font-bold uppercase tracking-wide" style={dim}>
              {DOC_LABEL[d.document] ?? d.document}
            </dt>
            <dd className="font-mono text-xl font-bold tabular-nums">
              <Uptime count={d.count} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function UfTable({ report }: { report: MonthlyReportDTO }) {
  const positions = rankPositions(report.ufs.map((row) => uptimePercent(row.uptime)));
  return (
    <section
      aria-labelledby="por-estado"
      className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <h2 id="por-estado" className="text-xl font-semibold">
        Por estado
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead>
            <tr className="text-xs font-bold uppercase tracking-wide" style={dim}>
              <th scope="col" className="pb-2 pr-3">
                #
              </th>
              <th scope="col" className="pb-2 pr-4">
                Estado
              </th>
              <th scope="col" className="pb-2 pr-4 text-right">
                Geral
              </th>
              {COLUMNS.map((document) => (
                <th key={document} scope="col" className="pb-2 pr-4 text-right normal-case">
                  {DOC_LABEL[document] ?? document}
                </th>
              ))}
              <th scope="col" className="pb-2 text-right">
                Ocorrências
              </th>
            </tr>
          </thead>
          <tbody>
            {report.ufs.map((row, i) => (
              <tr key={row.uf} className="border-t">
                <td className="py-2.5 pr-3 font-mono" style={dim}>
                  {positions[i]}
                </td>
                <th scope="row" className="py-2.5 pr-4 font-semibold">
                  <span className="flex items-center gap-2.5 whitespace-nowrap">
                    <img
                      src={flagSrc(row.uf)}
                      alt=""
                      width={24}
                      height={17}
                      loading="lazy"
                      className="rounded-[3px]"
                    />
                    {UF_NAME[row.uf] ?? row.uf}
                  </span>
                </th>
                <td className="py-2.5 pr-4 text-right font-semibold">
                  <Uptime count={row.uptime} />
                </td>
                {COLUMNS.map((document) => (
                  <td key={document} className="py-2.5 pr-4 text-right">
                    <Uptime count={row.documents[document]} />
                  </td>
                ))}
                <td className="py-2.5 text-right">{COUNT.format(row.incidents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LongestIncidents({ report }: { report: MonthlyReportDTO }) {
  return (
    <section
      aria-labelledby="mais-longas"
      className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mais-longas" className="text-xl font-semibold">
          Ocorrências mais longas
        </h2>
        <a
          href={pageHref(INCIDENTS)}
          className="text-sm font-semibold hover:underline"
          style={link}
        >
          Todas as ocorrências dos últimos 90 dias
        </a>
      </div>
      {report.longestIncidents.length === 0 ? (
        <p className="text-sm" style={dim}>
          Nenhuma ocorrência no mês.
        </p>
      ) : (
        <ol className="flex flex-col">
          {report.longestIncidents.map((incident) => {
            const start = Date.parse(incident.start);
            const meta = STATE_META[incident.state];
            return (
              <li
                key={`${incident.document}:${incident.authorizer}:${incident.start}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t py-3 text-sm first:border-t-0"
              >
                <span
                  className="color-mark h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: meta.color }}
                  aria-hidden
                />
                <span className="min-w-[14rem] flex-1 font-semibold">
                  {DOC_LABEL[incident.document] ?? incident.document} em{' '}
                  {authorizerLabel(incident.authorizer)}
                  <span className="font-normal" style={dim}>
                    {' '}
                    · {meta.label.toLowerCase()} · {incident.ufs.join(', ')}
                  </span>
                </span>
                <span style={dim}>
                  {formatDate(start)} às {formatTime(start)}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatDuration(incidentDurationMs(incident, report.month))}
                  {incident.end === null ? ' (até o fim do mês)' : ''}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function HowItWorks({ report }: { report?: MonthlyReportDTO | null }) {
  const since = report?.incidentsSince ? Date.parse(report.incidentsSince) : null;
  return (
    <section id="como-medimos" className="flex gap-3 rounded-2xl border p-5 sm:p-6" style={card}>
      <Info className="mt-0.5 h-5 w-5 shrink-0" style={link} aria-hidden />
      <div className="flex min-w-0 flex-col gap-2 text-sm leading-relaxed">
        <h2 className="text-xl font-semibold">Como o relatório é feito</h2>
        <p style={dim}>
          A coleta lê o status de cada webservice de 5 em 5 minutos. A disponibilidade do mês é a
          parcela dessas leituras em que o serviço estava no ar, somando todos os documentos medidos
          no estado. Uma ocorrência é um trecho fora do ar ou instável de um autorizador num
          documento; uma queda do SVRS que atinge vários estados conta uma vez no total do mês e uma
          vez em cada estado da tabela. Leituras sem dados da fonte não contam.
          {report?.nfse?.length
            ? ' A NFS-e Nacional não passa pela SEFAZ dos estados, então fica fora dessas contas e tem a sua própria parte.'
            : ''}
        </p>
        <p style={dim}>
          O relatório é gravado no dia 1º do mês seguinte, no horário de Brasília, e não é
          recalculado depois.
          {since !== null && Number.isFinite(since)
            ? ` As ocorrências deste mês contam a partir de ${formatDate(since)}, quando o arquivo de ocorrências começou.`
            : ''}
        </p>
        {/* No índice o link do feed já fica junto da lista dos meses. */}
        {report && <FeedLink />}
      </div>
    </section>
  );
}
