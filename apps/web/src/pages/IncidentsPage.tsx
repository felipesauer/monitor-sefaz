import { useMemo, useState } from 'react';
import { Download, History } from 'lucide-react';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { POLL_INTERVAL_MS, useIncidentArchive, useStatusSnapshot } from '../hooks/useStatus.js';
import { useNow } from '../hooks/useNow.js';
import { useUrlFilter } from '../hooks/useUrlFilter.js';
import { useTheme } from '../hooks/useTheme.js';
import { Select } from '../components/Select.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { Footer } from '../components/Footer.js';
import { IncidentList } from '../components/IncidentList.js';
import { DOC_LABEL, UF_NAME, NO_DATA } from '../lib/labels.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import {
  archiveWithLiveStatus,
  filterIncidents,
  incidentsCsv,
  incidentsPerDay,
  longestIncident,
  medianRecoveryMs,
  mostAffectedUf,
  previousPeriodCount,
  summarizeIncidents,
} from '../lib/incidentArchive.js';
import { shortList } from '../lib/trends.js';
import { IncidentDayChart, IncidentDayLegend } from '../components/IncidentDayChart.js';
import { formatDuration, formatFullDate, isStale } from '../lib/time.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { missingFileText } from '../lib/selfHost.js';
import { UpdateInfo } from '../components/UpdateInfo.js';
import { LoadNotice } from '../components/LoadNotice.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };

const UFS_BY_NAME: readonly UF[] = [...ALL_UFS].sort((a, b) =>
  (UF_NAME[a] ?? a).localeCompare(UF_NAME[b] ?? b, 'pt-BR')
);

const PERIODS = [
  { days: 7, label: '7 dias' },
  { days: 30, label: '30 dias' },
  { days: 90, label: '90 dias' },
] as const;

const KINDS = [
  { value: 'ALL', label: 'Todas' },
  { value: 'DOWN', label: 'Fora do ar' },
  { value: 'SLOWDOWN', label: 'Instáveis' },
] as const;
type Kind = (typeof KINDS)[number]['value'];

/** Os valores que os filtros aceitam no endereço. */
const DAYS = PERIODS.map((p) => String(p.days));
const KIND_VALUES = KINDS.map((k) => k.value);

/** Quantas ocorrências a lista mostra de cada vez, como no protótipo. */
const PAGE_SIZE = 40;

/** Baixa o texto como arquivo, sem passar por servidor. */
function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const shortDate = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

/**
 * Aba de ocorrências: o arquivo de 90 dias que a coleta guarda em
 * `incidents.json`, com filtro por estado, documento e período. Serve para
 * consultar uma queda depois que ela saiu das 72h do painel.
 */
export function IncidentsPage() {
  const { toggle } = useTheme();
  const [ufFilter, setUfFilter] = useUrlFilter<string>('uf', 'ALL', ALL_UFS);
  const [docFilter, setDocFilter] = useUrlFilter<string>('documento', 'ALL', DOCUMENTS);
  const [daysFilter, setDaysFilter] = useUrlFilter<string>('dias', '30', DAYS);
  const days = Number(daysFilter);
  const [kind, setKind] = useUrlFilter<Kind>('tipo', 'ALL', KIND_VALUES);
  // Quantas linhas a lista mostra; volta ao começo quando um filtro muda.
  const filterKey = `${ufFilter}|${docFilter}|${days}|${kind}`;
  const [page, setPage] = useState({ key: filterKey, size: PAGE_SIZE });
  const visible = page.key === filterKey ? page.size : PAGE_SIZE;
  const status = useStatusSnapshot(POLL_INTERVAL_MS);
  const archive = useIncidentArchive();
  const archiveLoading = !archive.data && !archive.isError;
  // Sem o arquivo (404) a consulta devolve um vazio com data zero: não há registro
  // para contar, e "0 ocorrências" seria mentira.
  const file = useMemo(
    () => archiveWithLiveStatus(archive.data, status.data),
    [archive.data, status.data]
  );
  // O "agora" da página: o fim da janela e a duração das ocorrências em andamento.
  const now = file ? Math.max(Date.parse(file.updatedAt), 0) || Date.now() : 0;

  const uf = ufFilter === 'ALL' ? undefined : ufFilter;
  const clock = useNow();
  const stale = !!file && isStale(now, clock);

  const all = useMemo(() => (file ? incidentsFromArchive(file, 0, uf) : []), [file, uf]);
  const shown = filterIncidents(all, {
    document: docFilter === 'ALL' ? undefined : docFilter,
    since: now - days * 86_400_000,
  }).filter((i) => kind === 'ALL' || i.state === kind);
  const perDay = file ? incidentsPerDay(shown, now, days) : null;
  const top = mostAffectedUf(shown);
  const summary = summarizeIncidents(shown, now);
  const since = file ? Date.parse(file.since) : 0;
  const median = medianRecoveryMs(shown);
  const longest = longestIncident(shown, now);
  // Comparação com os mesmos dias logo antes, com os mesmos filtros.
  const previous = file
    ? previousPeriodCount(
        all.filter((i) => kind === 'ALL' || i.state === kind),
        { document: docFilter === 'ALL' ? undefined : docFilter },
        now,
        days,
        since
      )
    : null;
  const countContext =
    summary.ongoing > 0
      ? `${summary.ongoing} em andamento ${stale ? 'na última leitura' : 'agora'}`
      : previous === null
        ? 'Nenhuma em andamento'
        : previous === summary.count
          ? `Igual aos ${days} dias anteriores`
          : previous < summary.count
            ? `${summary.count - previous} a mais que nos ${days} dias anteriores`
            : `${previous - summary.count} a menos que nos ${days} dias anteriores`;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="incidents" onToggleTheme={toggle} />

      <PageHero
        eyebrow="Ocorrências"
        title="Ocorrências da SEFAZ"
        width="max-w-7xl"
        intro={
          <>
            Cada vez que um webservice da SEFAZ ficou fora do ar ou instável nos últimos 90 dias,
            com início, fim e duração, medido de 5 em 5 minutos. Serve para consultar uma
            indisponibilidade depois que ela sai do painel.
          </>
        }
      >
        <KpiStrip>
          <Kpi
            label="Ocorrências no período"
            loading={archiveLoading}
            tone={file && summary.ongoing > 0 ? 'bad' : undefined}
            context={file && <span>{countContext}</span>}
          >
            {file ? summary.count : NO_DATA}
          </Kpi>
          <Kpi
            label="Tempo médio até voltar"
            small
            loading={archiveLoading}
            context={
              file && (
                <span>
                  {median !== null
                    ? `Metade voltou em até ${formatDuration(median)}`
                    : 'Nenhuma voltou ainda'}
                </span>
              )
            }
          >
            {summary.meanRecoveryMs !== null ? formatDuration(summary.meanRecoveryMs) : NO_DATA}
          </Kpi>
          <Kpi
            label="A mais longa"
            small
            loading={archiveLoading}
            context={
              longest ? (
                <span>
                  {DOC_LABEL[longest.document] ?? longest.document} em {shortList(longest.ufs, 2)},{' '}
                  {shortDate.format(longest.start)}
                  {longest.end === null && ', ainda aberta'}
                </span>
              ) : (
                file && <span>Nenhuma no período</span>
              )
            }
          >
            {summary.longestMs !== null ? formatDuration(summary.longestMs) : NO_DATA}
          </Kpi>
          <Kpi
            label="Estado com mais"
            small
            text
            loading={archiveLoading}
            tone={file && !top ? 'ok' : undefined}
            context={
              top ? (
                <span>
                  {top.count} de {summary.count}{' '}
                  {summary.count === 1 ? 'ocorrência' : 'ocorrências'} (
                  {Math.round((top.count / Math.max(1, summary.count)) * 100)}%)
                </span>
              ) : (
                file && <span>Nenhum estado com queda</span>
              )
            }
          >
            {!file ? NO_DATA : top ? (UF_NAME[top.uf] ?? top.uf) : 'Nenhum'}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6"
      >
        <section
          className="flex flex-wrap items-end gap-3 rounded-2xl border p-4 sm:p-5"
          style={card}
        >
          <Select
            label="Estado"
            value={ufFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              ...UFS_BY_NAME.map((uf) => ({ value: uf, label: `${UF_NAME[uf]} (${uf})` })),
            ]}
            onChange={(v) => setUfFilter(v)}
          />
          <Select
            label="Documento"
            value={docFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              ...DOCUMENTS.map((d) => ({ value: d, label: DOC_LABEL[d] ?? d })),
            ]}
            onChange={(v) => setDocFilter(v)}
          />
          <div role="group" aria-label="Período" className="flex flex-wrap gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                type="button"
                aria-pressed={p.days === days}
                onClick={() => setDaysFilter(String(p.days))}
                className="rounded-md border px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  borderColor: p.days === days ? 'var(--accent)' : 'var(--border)',
                  color: p.days === days ? 'var(--text)' : 'var(--text-dim)',
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Select label="Tipo" value={kind} options={KINDS} onChange={(v) => setKind(v as Kind)} />
          <button
            type="button"
            disabled={!file || shown.length === 0}
            onClick={() =>
              download(
                `ocorrencias-sefaz-${days}-dias.csv`,
                incidentsCsv(shown, now),
                'text/csv;charset=utf-8'
              )
            }
            className="ml-auto inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ color: 'var(--text)' }}
          >
            <Download aria-hidden className="h-3.5 w-3.5" />
            Baixar CSV
          </button>
        </section>

        {(file || archiveLoading) && (
          <section className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6" style={card}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Ocorrências por dia</h2>
                <p className="text-sm" style={dim}>
                  Últimos {days} dias, pelo dia em que cada uma começou.
                </p>
              </div>
              <IncidentDayLegend />
            </div>
            {perDay ? (
              <IncidentDayChart days={perDay} />
            ) : (
              // Mesmo tamanho do gráfico, para a página não pular quando o arquivo chega.
              <div className="h-[152px]" />
            )}
          </section>
        )}

        {/* Altura mínima: a lista chega depois do HTML pronto, e sem essa reserva o
            rodapé (visível no celular enquanto carrega) pulava para baixo, com CLS
            de 0,25 no Lighthouse. Com ela o rodapé já nasce fora da tela. */}
        <section className="min-h-[70vh] rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <History className="h-4 w-4" style={{ color: 'var(--link)' }} />
            {file
              ? `${summary.count} ${summary.count === 1 ? 'ocorrência' : 'ocorrências'} no período`
              : 'Ocorrências no período'}
          </h2>
          {file && (
            <div className="mb-3">
              <UpdateInfo generatedAt={file.updatedAt} />
            </div>
          )}
          {archive.isLoading && <SkeletonLines lines={4} label="Carregando as ocorrências…" />}
          <LoadNotice query={archive} what="as ocorrências" className="mb-3" />
          {archive.data && !file && (
            <p className="text-sm" style={dim}>
              {missingFileText(
                'As ocorrências não estão disponíveis',
                'O arquivo de ocorrências começa a ser gravado na próxima coleta.'
              )}
            </p>
          )}
          {file && (
            <IncidentList
              incidents={shown}
              showService
              recordLinks
              now={now}
              stale={stale}
              limit={visible}
              onMore={() => setPage({ key: filterKey, size: visible + PAGE_SIZE })}
              emptyText="Nenhuma ocorrência no período com esses filtros."
            />
          )}
          {file && (
            <p className="mt-4 text-xs leading-relaxed" style={dim}>
              Registro desde {formatFullDate(since)}, horários de Brasília. Contingência conta como
              no ar e leituras sem dados da fonte não abrem ocorrência. Serviços do mesmo
              autorizador que caíram juntos aparecem como uma ocorrência só; com um estado
              escolhido, os horários são os dele.
            </p>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
