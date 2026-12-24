import { useDeferredValue, useMemo, useState } from 'react';
import type { ServiceStatusDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import type { HistorySeries } from '../api/DataSource.js';
import {
  useHistorySeries,
  useIncidentArchive,
  useStatusSnapshot,
  POLL_INTERVAL_MS,
} from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { HomeHero } from '../components/HomeHero.js';
import { ButtonLink } from '../components/ButtonLink.js';
import { useUrlFilter, useUrlList } from '../hooks/useUrlFilter.js';
import { useTvMode } from '../hooks/useTvMode.js';
import { useNearViewport } from '../hooks/useNearViewport.js';
import type { DocumentFilter } from '../components/DocFilter.js';
import { UfSections } from '../components/UfSections.js';
import { DocTimelineCard, ProblemsCard } from '../components/HomeCharts.js';
import { RecentIncidents } from '../components/RecentIncidents.js';
import { MaintenanceNotice } from '../components/MaintenanceNotice.js';
import type { Incident } from '../lib/incidents.js';
import { recentIncidents } from '../lib/recentIncidents.js';
import { ServiceDetailPanel } from '../components/ServiceDetailPanel.js';
import { Footer } from '../components/Footer.js';
import { BrazilMap } from '../components/BrazilMap.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { NoScriptNotice } from '../components/NoScriptNotice.js';
import { HydrateLater } from '../components/HydrateLater.js';
import { MyUfsNote, MyUfsPicker } from '../components/MyUfs.js';
import { UfGrid } from '../components/UfGrid.js';
import { needsAttention, STATE_SEVERITY } from '../components/serviceState.js';
import { ufsWithoutStatus } from '../lib/coverage.js';
import { DOC_LABEL } from '../lib/labels.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { ALL_UFS, type DocumentType } from '@monitor-sefaz/catalog';

const NO_SERVICES: ServiceStatusDTO[] = [];
const NO_SERIES: HistorySeries = {};
const NO_INCIDENTS: readonly Incident[] = [];
const noop = (): void => {};
/** Como mostrar os estados; o valor vai no endereço (`?ver=compacta`). */
const UF_VIEWS = ['estados', 'servicos', 'compacta'] as const;
/** O rodapé não depende de nada da página: o mesmo elemento sempre. */
const LATER_FOOTER = (
  <HydrateLater>
    <Footer />
  </HydrateLater>
);

/** Estado agregado (pior) de uma UF entre os serviços visíveis, colore o chip. */
function aggregateUfStates(
  services: ServiceStatusDTO[]
): { uf: string; state: ServiceStateValue }[] {
  const worst = new Map<string, ServiceStateValue>();
  for (const s of services) {
    const cur = worst.get(s.uf);
    if (!cur || STATE_SEVERITY[s.state] > STATE_SEVERITY[cur]) {
      worst.set(s.uf, s.state);
    }
  }
  return [...worst.entries()]
    .map(([uf, state]) => ({ uf, state }))
    .sort((a, b) => a.uf.localeCompare(b.uf));
}

/** Página principal: status page de disponibilidade da SEFAZ (produção). */
export function DashboardPage() {
  const { toggle } = useTheme();

  const tv = useTvMode();
  const [docFilter, setDocFilter] = useState<DocumentFilter>('ALL');
  const [selected, setSelected] = useState<ServiceStatusDTO | null>(null);
  const [ufView, setUfView] = useUrlFilter('ver', 'estados', UF_VIEWS);
  const [myUfs, setMyUfs] = useUrlList('ufs', ALL_UFS);
  const shownUfs = myUfs.length > 0 ? myUfs : ALL_UFS;
  const [onlyProblems, setOnlyProblems] = useState(false);

  const refresh = POLL_INTERVAL_MS;
  const status = useStatusSnapshot(refresh);
  const series = useHistorySeries();

  // O status e o histórico chegam juntos e redesenham ~5.000 elementos (mapa,
  // gráficos, 27 estados). Com o valor adiado, o React faz esse trabalho em
  // segundo plano, em fatias, e a página segue respondendo enquanto isso; a
  // versão anterior (ou os cards de espera) fica na tela até terminar.
  const statusData = useDeferredValue(status.data);
  const seriesData = useDeferredValue(series.data);
  const statusLoading = !statusData && !status.isError;
  // Gráficos e ocorrências ficam abaixo da dobra no celular: só montam (e só
  // percorrem as 72h de todas as séries) quando a pessoa rola até perto deles.
  // No modo TV a tela inteira é a vitrine, então monta tudo de uma vez.
  const [docsRef, docsNear] = useNearViewport<HTMLDivElement>(!tv);
  const [lowerRef, lowerNear] = useNearViewport<HTMLDivElement>(!tv);
  const archive = useIncidentArchive(lowerNear);
  const archiveData = archive.data;

  const all = useMemo(() => statusData?.services ?? [], [statusData]);

  // Chips de UF respeitam o filtro de documento (cor agregada por UF).
  const docScoped = useMemo(
    () => (docFilter === 'ALL' ? all : all.filter((s) => s.document === docFilter)),
    [all, docFilter]
  );
  const ufStates = useMemo(() => aggregateUfStates(docScoped), [docScoped]);

  // UFs sem leitura do documento filtrado (ex.: BP-e em MG, MS, MT, PR e SP, que
  // não têm fonte pública e só aparecem no modo `soap`).
  const uncovered = useMemo(
    () =>
      statusData && docFilter !== 'ALL'
        ? ufsWithoutStatus(all, docFilter).filter((uf) => shownUfs.includes(uf))
        : [],
    [statusData, all, docFilter, shownUfs]
  );

  // O filtro de documento, ordenado por severidade (pior primeiro).
  const visible = useMemo(() => {
    return [...docScoped].sort(
      (a, b) =>
        STATE_SEVERITY[b.state] - STATE_SEVERITY[a.state] ||
        a.uf.localeCompare(b.uf) ||
        a.document.localeCompare(b.document)
    );
  }, [docScoped]);

  const selectedLive = selected ? (all.find((s) => s.id === selected.id) ?? selected) : null;

  // Ocorrências das últimas 72h, nos documentos que o filtro deixa ver.
  const incidents = useMemo(() => {
    if (!archiveData || !statusData) return undefined;
    const docs = new Set<string>(docFilter === 'ALL' ? DOCUMENTS : [docFilter]);
    return recentIncidents(archiveData, statusData, seriesData)?.filter((i) =>
      docs.has(i.document)
    );
  }, [archiveData, seriesData, statusData, docFilter]);

  // Agrupamento por estado (ADR-18): os documentos e os estados que os filtros deixam ver.
  const shownDocuments = useMemo<readonly DocumentType[]>(
    () => (docFilter === 'ALL' ? DOCUMENTS : [docFilter as DocumentType]),
    [docFilter]
  );

  // O histórico, ou o status que dá a hora dele, não carregou: nada a esperar.
  const seriesError = (!seriesData && series.isError) || (!statusData && status.isError);
  // A série só faz falta às ocorrências quando o arquivo delas não existe ou parou.
  const incidentsError =
    !incidents && (archiveData ? seriesError : archive.isError || (!statusData && status.isError));

  // Cada pedaço abaixo do topo hidrata depois, em fatias (HydrateLater). O
  // elemento é memorizado com os valores adiados: quando o status chega, o
  // React re-renderiza a página com urgência, e um pedaço ainda não hidratado
  // que recebesse props novas teria de ser hidratado ali mesmo, de uma vez.
  // Com o mesmo elemento, ele fica para a passada lenta.
  const mapPart = useMemo(
    () => (
      <HydrateLater>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <BrazilMap
            ufStates={ufStates}
            docFilter={docFilter}
            onDocFilter={setDocFilter}
            services={docScoped}
            documents={shownDocuments}
            loading={statusLoading}
          />
          <div ref={docsRef} className="flex min-w-0">
            <DocTimelineCard
              series={docsNear ? seriesData : undefined}
              documents={shownDocuments}
              end={statusData ? Date.parse(statusData.generatedAt) : undefined}
              error={seriesError}
            />
          </div>
        </div>
      </HydrateLater>
    ),
    [
      ufStates,
      docFilter,
      docScoped,
      shownDocuments,
      statusLoading,
      docsRef,
      docsNear,
      seriesData,
      seriesError,
      statusData,
    ]
  );
  const lowerPart = useMemo(
    () => (
      <HydrateLater>
        <div
          ref={lowerRef}
          className="overview-deferred grid grid-cols-1 gap-6 [content-visibility:auto] lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]"
        >
          <RecentIncidents
            incidents={incidents ?? NO_INCIDENTS}
            now={Math.max(
              statusData ? Date.parse(statusData.generatedAt) : 0,
              archiveData ? Date.parse(archiveData.updatedAt) : 0
            )}
            loading={!incidents && !incidentsError}
            error={incidentsError}
          />
          <ProblemsCard
            series={lowerNear ? seriesData : undefined}
            end={statusData ? Date.parse(statusData.generatedAt) : undefined}
            error={seriesError}
          />
        </div>
      </HydrateLater>
    ),
    [
      lowerRef,
      incidents,
      incidentsError,
      archiveData,
      statusData,
      seriesData,
      seriesError,
      lowerNear,
    ]
  );
  // Uma atualização que falhou não apaga os estados que já estavam na tela.
  const statusError = status.isError && !statusData;
  const statesPart = useMemo(
    () => (
      <HydrateLater>
        {!tv && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="todos-os-estados" className="font-display text-xl font-semibold">
              {myUfs.length > 0 ? 'Meus estados' : 'Todos os estados'}
            </h2>
            <div className="relative flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={onlyProblems}
                onClick={() => setOnlyProblems((v) => !v)}
                className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                style={
                  onlyProblems
                    ? { borderColor: 'var(--accent)', color: 'var(--text)' }
                    : { color: 'var(--text-dim)' }
                }
              >
                Só com problema
              </button>
              <MyUfsPicker selected={myUfs} onChange={setMyUfs} />
              <ButtonLink
                href="#tv"
                title="Visão para tela de NOC: só o essencial, atualizando sozinha"
              >
                Modo TV
              </ButtonLink>
              <div
                className="flex flex-wrap gap-1 rounded-lg p-0.5"
                style={{ background: 'var(--surface-2)' }}
                role="group"
                aria-label="Como mostrar os estados"
              >
                {(
                  [
                    ['estados', 'Estados'],
                    ['servicos', 'Serviços'],
                    ['compacta', 'Lista compacta'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={ufView === value}
                    onClick={() => setUfView(value)}
                    className="rounded-md px-3 py-1 text-xs font-semibold transition-colors"
                    style={
                      ufView === value
                        ? {
                            background: 'var(--surface)',
                            color: 'var(--text)',
                            boxShadow: 'var(--shadow)',
                          }
                        : { color: 'var(--text-dim)' }
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <MyUfsNote selected={myUfs} onChange={tv ? undefined : setMyUfs} />
        {!tv && ufView === 'estados' && !statusError && (
          <UfGrid
            services={visible}
            documents={shownDocuments}
            ufs={shownUfs}
            loading={statusLoading}
            onlyProblems={onlyProblems}
          />
        )}
        {statusData && (tv || ufView !== 'estados') && (
          <UfSections
            deferOffscreen
            compact={tv || ufView === 'compacta'}
            services={
              onlyProblems && !tv ? visible.filter((s) => needsAttention(s.state)) : visible
            }
            documents={shownDocuments}
            ufs={shownUfs}
            series={seriesData ?? NO_SERIES}
            onSelect={setSelected}
          />
        )}
      </HydrateLater>
    ),
    [
      tv,
      onlyProblems,
      ufView,
      setUfView,
      myUfs,
      setMyUfs,
      statusError,
      visible,
      shownDocuments,
      shownUfs,
      statusLoading,
      statusData,
      seriesData,
    ]
  );

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header currentTab="home" onToggleTheme={toggle} generatedAt={status.data?.generatedAt} />

      <HomeHero
        services={status.data?.services}
        generatedAt={status.data?.generatedAt}
        error={!status.data && status.isError}
        tv={tv}
        series={seriesData}
      />

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6"
      >
        {tv && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold">Modo TV · atualiza sozinho a cada minuto</p>
            <ButtonLink href="#">Sair do modo TV</ButtonLink>
          </div>
        )}

        <LoadNotice query={status} what="o status" />

        <MaintenanceNotice />

        {mapPart}

        {/* Fora da tela, ocorrências e gráfico não são desenhados (content-visibility):
            o Chrome contava como salto o gráfico sendo montado lá embaixo, e a nota de
            estabilidade (CLS) da home subia. */}
        {lowerPart}

        {uncovered.length > 0 && docFilter !== 'ALL' && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-dim)' }}>
            Sem leitura de {DOC_LABEL[docFilter]} em {uncovered.join(', ')}; esses estados não
            aparecem na lista.
          </p>
        )}

        {statusLoading && tv && (
          // Os grupos por estado com cards de espera, do tamanho dos reais: a
          // página não pula quando o status chega.
          <UfSections
            loading
            deferOffscreen
            services={NO_SERVICES}
            documents={shownDocuments}
            ufs={shownUfs}
            series={NO_SERIES}
            onSelect={noop}
          />
        )}
        <NoScriptNotice />
        {statesPart}
      </main>

      {!tv && LATER_FOOTER}

      {selectedLive && (
        <ServiceDetailPanel service={selectedLive} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
