import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, History } from 'lucide-react';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { useIncidentArchive } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi } from '../components/Kpi.js';
import { Footer } from '../components/Footer.js';
import { IncidentList } from '../components/IncidentList.js';
import { DOC_LABEL, UF_NAME, NO_DATA } from '../lib/labels.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import {
  filterIncidents,
  incidentsCsv,
  incidentsPerDay,
  mostAffectedUf,
  summarizeIncidents,
} from '../lib/incidentArchive.js';
import { IncidentDayChart, IncidentDayLegend } from '../components/IncidentDayChart.js';
import { formatDuration } from '../lib/time.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
const select = 'rounded-md border px-2 py-1.5 text-sm';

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

/** Baixa o texto como arquivo, sem passar por servidor. */
function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});

/**
 * Aba de ocorrências: o arquivo de 90 dias que a coleta guarda em
 * `incidents.json`, com filtro por estado, documento e período. Serve para
 * comprovar uma queda depois que ela saiu das 72h do painel.
 */
export function IncidentsPage() {
  const { toggle } = useTheme();
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const [ufFilter, setUfFilter] = useState<string>('ALL');
  const [docFilter, setDocFilter] = useState<string>('ALL');
  const [days, setDays] = useState<number>(30);
  const [kind, setKind] = useState<Kind>('ALL');
  const archive = useIncidentArchive();
  // O "agora" da página: o fim da janela e a duração das ocorrências em andamento.
  const now = archive.data ? Math.max(Date.parse(archive.data.updatedAt), 0) || Date.now() : 0;

  const all = useMemo(
    () => (archive.data ? incidentsFromArchive(archive.data) : []),
    [archive.data]
  );
  const shown = filterIncidents(all, {
    uf: ufFilter === 'ALL' ? undefined : ufFilter,
    document: docFilter === 'ALL' ? undefined : docFilter,
    since: now - days * 86_400_000,
  }).filter((i) => kind === 'ALL' || i.state === kind);
  const perDay = archive.data ? incidentsPerDay(shown, now, days) : null;
  const top = mostAffectedUf(shown);
  const summary = summarizeIncidents(shown, now);
  const since = archive.data ? Date.parse(archive.data.since) : 0;
  const hasArchive = archive.data !== undefined && since > 0;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header
        homeHref={pageHref(HOME)}
        currentTab="incidents"
        onToggleTheme={toggle}
        refreshLabel={paused ? 'Atualização pausada' : 'Atualização automática'}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
        onRefresh={() => void queryClient.invalidateQueries()}
      />

      <PageHero
        eyebrow="Ocorrências"
        title="Ocorrências da SEFAZ"
        width="max-w-7xl"
        intro={
          <>
            Cada vez que um webservice da SEFAZ ficou fora do ar ou instável nos últimos 90 dias,
            com início, fim e duração, medido de 5 em 5 minutos. Serve para comprovar uma
            indisponibilidade depois que ela sai do painel.
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Ocorrências no período">{archive.data ? summary.count : NO_DATA}</Kpi>
          <Kpi label="Tempo médio até voltar" small>
            {archive.data && summary.meanRecoveryMs !== null
              ? formatDuration(summary.meanRecoveryMs)
              : NO_DATA}
          </Kpi>
          <Kpi label="A mais longa" small>
            {archive.data && summary.longestMs !== null
              ? formatDuration(summary.longestMs)
              : NO_DATA}
          </Kpi>
          <Kpi label="Estado com mais" small>
            {!archive.data ? NO_DATA : top ? `${top.uf} · ${top.count}` : 'Nenhum'}
          </Kpi>
        </dl>
      </PageHero>

      <main className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6">
        <section
          className="flex flex-wrap items-end gap-3 rounded-2xl border p-4 sm:p-5"
          style={card}
        >
          <label className="flex flex-col gap-1 text-xs font-semibold" style={dim}>
            Estado
            <select
              className={select}
              style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              value={ufFilter}
              onChange={(e) => setUfFilter(e.target.value)}
            >
              <option value="ALL">Todos</option>
              {UFS_BY_NAME.map((uf) => (
                <option key={uf} value={uf}>
                  {UF_NAME[uf]} ({uf})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold" style={dim}>
            Documento
            <select
              className={select}
              style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              value={docFilter}
              onChange={(e) => setDocFilter(e.target.value)}
            >
              <option value="ALL">Todos</option>
              {DOCUMENTS.map((d) => (
                <option key={d} value={d}>
                  {DOC_LABEL[d]}
                </option>
              ))}
            </select>
          </label>
          <div role="group" aria-label="Período" className="flex gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                type="button"
                aria-pressed={p.days === days}
                onClick={() => setDays(p.days)}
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
          <label className="flex flex-col gap-1 text-xs font-semibold" style={dim}>
            Tipo
            <select
              className={select}
              style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind)}
            >
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!archive.data || shown.length === 0}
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

        {/* Altura mínima: a lista chega depois do HTML pronto, e sem essa reserva o
            rodapé (visível no celular enquanto carrega) pulava para baixo, com CLS
            de 0,25 no Lighthouse. Com ela o rodapé já nasce fora da tela. */}
        <section className="min-h-[70vh] rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <History className="h-4 w-4" style={{ color: 'var(--link)' }} />
            {archive.data
              ? `${summary.count} ${summary.count === 1 ? 'ocorrência' : 'ocorrências'} no período`
              : 'Ocorrências no período'}
          </h2>
          {archive.isLoading && (
            <p className="text-sm" style={dim} aria-busy="true">
              Carregando as ocorrências…
            </p>
          )}
          {archive.data && (
            <IncidentList
              incidents={shown}
              showService
              now={now}
              limit={200}
              emptyText={
                hasArchive
                  ? 'Nenhuma ocorrência no período com esses filtros.'
                  : 'O arquivo de ocorrências começa a ser gravado na próxima coleta.'
              }
            />
          )}
          {hasArchive && (
            <p className="mt-4 text-xs leading-relaxed" style={dim}>
              Registro desde {dateFmt.format(since)}, horários de Brasília. Contingência conta como
              no ar e leituras sem dados da fonte não abrem ocorrência. Serviços do mesmo
              autorizador que caíram juntos aparecem como uma ocorrência só.
            </p>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
