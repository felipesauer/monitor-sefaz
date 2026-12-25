import { useMemo } from 'react';
import { ALL_UFS, type DocumentType, type UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  POLL_INTERVAL_MS,
  useDetails,
  useHistorySeries,
  useStatusSnapshot,
} from '../hooks/useStatus.js';
import { useUrlFilter } from '../hooks/useUrlFilter.js';
import { useTheme } from '../hooks/useTheme.js';
import { Select } from '../components/Select.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi, KpiStrip, KpiUnit } from '../components/Kpi.js';
import { shortList } from '../lib/trends.js';
import { Footer } from '../components/Footer.js';
import { MaintenanceBanners } from '../components/MaintenanceNotice.js';
import { UpdateInfo } from '../components/UpdateInfo.js';
import { NoScriptNotice } from '../components/NoScriptNotice.js';
import { UfChipLinks } from '../components/UfChipLinks.js';
import { STATE_META, stateTextColor } from '../components/serviceState.js';
import {
  AUTHORIZER_NAME,
  DOC_LABEL,
  UF_NAME,
  authorizerLabel,
  inUf,
  NO_DATA,
} from '../lib/labels.js';
import { joinList } from '../lib/list.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS, svcAlwaysActive, svcOf } from '../lib/ufFacts.js';
import { formatAge, formatDuration, formatTimeFrom } from '../lib/time.js';
import {
  CONTINGENCY_MODES,
  cellKey,
  contingencyModes,
  contingencySince,
  earliestStart,
  lastContingencyStart,
  type ContingencyStart,
  nfeSvcUfs,
  serviceMatrix,
  servicesInContingency,
  SVC_DOCUMENTS,
  svcState,
  svcUfs,
} from '../lib/contingency.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { ALL_DOC_NAMES, DocNames, NoHyphenBreak } from '../components/DocNames.js';

const weekdayTime = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };

const UFS_BY_NAME: readonly UF[] = [...ALL_UFS].sort((a, b) =>
  (UF_NAME[a] ?? a).localeCompare(UF_NAME[b] ?? b, 'pt-BR')
);

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

/** Rótulo curto de cada estado, para caber na célula da matriz. */
const SHORT_LABEL: Record<ServiceStateValue, string> = {
  OPERATIONAL: 'Normal',
  SLOWDOWN: 'Lento',
  DOWN: 'Fora',
  CONTINGENCY: 'Contingência',
  ERROR: 'Sem dados',
};

/** Selo com ponto e fundo na cor do estado. */
function StateChip({ state, label }: { state: ServiceStateValue; label?: string }) {
  const { color } = STATE_META[state];
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{
        background: `color-mix(in srgb, ${color} 16%, var(--surface))`,
        color: stateTextColor(color),
      }}
    >
      <span
        className="color-mark h-1.5 w-1.5 rounded-full"
        style={{ background: color }}
        aria-hidden
      />
      {label ?? SHORT_LABEL[state]}
    </span>
  );
}

/** Os documentos de um estado em contingência, num cartão só. */
function ContingencyCard({
  uf,
  services,
  since,
}: {
  uf: string;
  services: ServiceStatusDTO[];
  since: ContingencyStart | null;
}) {
  const sinceMs = since ? Date.parse(since.since) : NaN;
  const now = Date.now();
  const docs = services.map((s) => DOC_LABEL[s.document] ?? s.document);
  // Na contingência quem autoriza é o SVC, e não a SEFAZ que caiu.
  const svcs = services.map((s) => svcOf(s.document as DocumentType, uf as UF));
  const via = svcs.includes(null) ? [] : [...new Set(svcs.map((c) => authorizerLabel(c!)))];
  return (
    // Cresce até fechar a linha: um estado sozinho em contingência ocupa a largura toda.
    <li className="min-w-0 grow basis-full md:basis-[calc((100%-0.75rem)/2)]">
      <a
        href={pageHref({ kind: 'uf', uf: uf as UF })}
        className="flex h-full items-center gap-3.5 rounded-xl border p-4 transition-shadow hover:shadow-[var(--shadow-lift)]"
        style={{
          background: 'var(--surface)',
          borderColor: 'color-mix(in srgb, var(--contingency) 22%, var(--border))',
          color: 'var(--text)',
        }}
      >
        <img
          src={flagSrc(uf)}
          alt=""
          width={40}
          height={28}
          loading="lazy"
          className="h-7 w-10 shrink-0 rounded object-cover"
          style={{ boxShadow: '0 0 0 1px var(--border)' }}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-bold">
            {UF_NAME[uf as UF] ?? uf} · {joinList(docs)}
          </span>
          <span className="text-[13px]" style={dim}>
            {via.length > 0 ? <>Autorizando pelo {joinList(via)}</> : 'Em contingência'}
            {since && !since.atEdge && <> desde {formatTimeFrom(sinceMs, now)}</>}.
          </span>
        </span>
        {since && (
          <span
            className="shrink-0 font-mono text-[13px] font-bold"
            style={{ color: stateTextColor('var(--contingency)') }}
          >
            {since.atEdge
              ? `há mais de ${formatAge(now - sinceMs)}`
              : `há ${formatDuration(now - sinceMs)}`}
          </span>
        )}
      </a>
    </li>
  );
}

/** O que conferir antes de emitir em contingência. */
const BEFORE_STEPS = [
  <>
    Veja no{' '}
    <a href={pageHref(HOME)} className="underline" style={{ color: 'var(--link)' }}>
      painel
    </a>{' '}
    se a queda é da SEFAZ ou só da sua conexão.
  </>,
  <>Confira se o estado já publicou aviso de contingência.</>,
  <>Escolha a modalidade do documento na lista abaixo e anote o horário de entrada.</>,
  <>Quando o autorizador voltar, transmita o que ficou pendente dentro do prazo.</>,
];

/**
 * Aba de contingência: quem está em contingência agora, a matriz documento ×
 * UF com o estado de cada serviço, os SVC da NF-e com a saúde de cada um e as
 * modalidades de contingência de cada documento.
 *
 * Tudo é calculado no navegador a partir do que o painel já lê (status,
 * histórico e details.json), e a parte de referência sai do catalog: ela vai
 * no HTML pré-renderizado, para busca e para quem lê sem JS.
 */
export function ContingencyPage() {
  const { toggle } = useTheme();
  const [docFilter, setDocFilter] = useUrlFilter<string>('documento', 'ALL', DOCUMENTS);
  const [ufFilter, setUfFilter] = useUrlFilter<string>('uf', 'ALL', ALL_UFS);

  const status = useStatusSnapshot(POLL_INTERVAL_MS);
  const series = useHistorySeries();
  const details = useDetails();

  const services = useMemo(
    () =>
      (status.data?.services ?? []).filter(
        (s) =>
          (docFilter === 'ALL' || s.document === docFilter) &&
          (ufFilter === 'ALL' || s.uf === ufFilter)
      ),
    [status.data, docFilter, ufFilter]
  );
  const active = useMemo(() => servicesInContingency(services), [services]);
  const matrix = useMemo(() => serviceMatrix(services), [services]);
  // Um cartão por estado, na ordem em que o estado aparece primeiro.
  const activeByUf = useMemo(() => {
    const byUf = new Map<string, ServiceStatusDTO[]>();
    for (const s of active) byUf.set(s.uf, [...(byUf.get(s.uf) ?? []), s]);
    return [...byUf.entries()];
  }, [active]);

  const documents = docFilter === 'ALL' ? DOCUMENTS : DOCUMENTS.filter((d) => d === docFilter);
  const ufs = ufFilter === 'ALL' ? UFS_BY_NAME : UFS_BY_NAME.filter((u) => u === ufFilter);
  // Um bloco por documento que usa SVC (NF-e e CT-e), com os filtros aplicados.
  const svcBlocks = SVC_DOCUMENTS.filter((d) => docFilter === 'ALL' || docFilter === d)
    .map((document) => ({
      document,
      totals: svcUfs(document),
      svcs: svcUfs(document).map((s) => ({
        ...s,
        ufs: ufFilter === 'ALL' ? s.ufs : s.ufs.filter((u) => u === ufFilter),
      })),
    }))
    .filter((b) => b.svcs.some((s) => s.ufs.length > 0));
  const showSvc = svcBlocks.length > 0;

  // No país todo, sem os filtros: é o número do topo.
  const inContingency = (status.data?.services ?? []).filter(
    (s) => s.state === 'CONTINGENCY'
  ).length;
  const contingencyUfs = [
    ...new Set(
      (status.data?.services ?? []).filter((s) => s.state === 'CONTINGENCY').map((s) => s.uf)
    ),
  ].sort();
  // Quantos serviços passaram por contingência no histórico do site, que guarda 3 dias.
  const recentContingency = useMemo(
    () =>
      series.data
        ? Object.values(series.data).filter((points) =>
            points.some((p) => p.state === 'CONTINGENCY')
          ).length
        : null,
    [series.data]
  );

  // A entrada em contingência mais recente, para o número "Última ativação".
  const lastStart = useMemo(() => lastContingencyStart(series.data), [series.data]);
  const lastService = lastStart
    ? status.data?.services.find((s) => s.id === lastStart.id)
    : undefined;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header
        homeHref={pageHref(HOME)}
        currentTab="contingency"
        onToggleTheme={toggle}
        generatedAt={status.data?.generatedAt}
      />

      <PageHero
        eyebrow="Contingência"
        title="Contingência da SEFAZ por documento e estado"
        width="max-w-7xl"
        intro={
          <>
            Veja quais serviços estão operando em contingência agora, como está cada documento em
            cada UF, para qual SVC vão a NF-e e o CT-e de cada estado e como emitir em contingência
            a <DocNames names={ALL_DOC_NAMES} />.
          </>
        }
      >
        <KpiStrip>
          <Kpi
            label="Em contingência agora"
            loading={status.isLoading}
            tone={status.data && inContingency === 0 ? 'ok' : undefined}
            context={
              status.data && (
                <span>
                  {contingencyUfs.length > 0
                    ? `Em ${shortList(contingencyUfs, 4)}`
                    : recentContingency === null
                      ? 'Todos no modo normal'
                      : recentContingency === 0
                        ? 'Nenhum nos últimos 3 dias'
                        : `${recentContingency} ${recentContingency === 1 ? 'esteve' : 'estiveram'} nos últimos 3 dias`}
                </span>
              )
            }
          >
            {status.data ? (
              inContingency === 0 ? (
                'Nenhum'
              ) : (
                <>
                  {inContingency}
                  <KpiUnit> {inContingency === 1 ? 'serviço' : 'serviços'}</KpiUnit>
                </>
              )
            ) : (
              NO_DATA
            )}
          </Kpi>
          {nfeSvcUfs().map(({ svc, ufs }) => (
            <Kpi
              key={svc}
              label={`NF-e no ${authorizerLabel(svc)}`}
              context={<span>{shortList(ufs, 4)}</span>}
            >
              {ufs.length}
              <KpiUnit> estados</KpiUnit>
            </Kpi>
          ))}
          <Kpi
            label="Última ativação"
            small
            loading={series.isLoading}
            context={
              <span>
                {lastStart
                  ? lastService
                    ? `${DOC_LABEL[lastService.document] ?? lastService.document} em ${lastService.uf}`
                    : 'Nos últimos 3 dias'
                  : series.data
                    ? 'Nenhuma nos últimos 3 dias'
                    : 'O histórico não carregou'}
              </span>
            }
          >
            {lastStart
              ? lastStart.atEdge
                ? `Há mais de ${formatAge(Date.now() - Date.parse(lastStart.since))}`
                : weekdayTime.format(new Date(lastStart.since))
              : series.data
                ? 'Nenhuma'
                : NO_DATA}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 print:px-0"
      >
        <MaintenanceBanners documents={DOCUMENTS} />
        <section
          className="flex flex-wrap items-end gap-3 rounded-2xl border p-4"
          style={card}
          aria-label="Filtros"
        >
          <Select
            label="Documento"
            value={docFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              ...DOCUMENTS.map((d) => ({ value: d, label: DOC_LABEL[d] ?? d })),
            ]}
            onChange={(v) => setDocFilter(v)}
          />
          <Select
            label="Estado"
            value={ufFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              ...UFS_BY_NAME.map((uf) => ({ value: uf, label: `${UF_NAME[uf]} (${uf})` })),
            ]}
            onChange={(v) => setUfFilter(v)}
          />
          {status.data && (
            <div className="sm:ml-auto">
              <UpdateInfo generatedAt={status.data.generatedAt} />
            </div>
          )}
        </section>

        <section
          className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6"
          style={{
            ...card,
            background: 'color-mix(in srgb, var(--contingency) 4%, var(--surface))',
            borderColor: 'color-mix(in srgb, var(--contingency) 28%, var(--border))',
          }}
        >
          <h2 className="flex items-center gap-2.5 text-xl font-semibold [overflow-wrap:anywhere]">
            <span
              className="color-mark h-2.5 w-2.5 rounded-full"
              style={{
                background: 'var(--contingency)',
                boxShadow: '0 0 0 4px color-mix(in srgb, var(--contingency) 20%, transparent)',
              }}
              aria-hidden
            />
            Em contingência agora
          </h2>
          <NoScriptNotice />
          {status.isLoading && <SkeletonLines lines={3} label="Carregando o status ao vivo…" />}
          <LoadNotice query={status} what="o status" />
          {status.data &&
            (activeByUf.length > 0 ? (
              <ul className="flex flex-wrap gap-3">
                {activeByUf.map(([uf, list]) => {
                  // O começo mais antigo entre os documentos do estado.
                  const since = earliestStart(
                    list.map((s) => contingencySince(series.data?.[s.id]))
                  );
                  return <ContingencyCard key={uf} uf={uf} services={list} since={since} />;
                })}
              </ul>
            ) : (
              <p className="text-sm" style={dim}>
                Nenhum serviço {docFilter === 'ALL' && ufFilter === 'ALL' ? '' : 'do filtro '}
                está em contingência na última leitura.
              </p>
            ))}
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {showSvc ? (
            <div className="flex flex-col gap-6">
              {svcBlocks.map(({ document, totals, svcs }) => {
                const doc = DOC_LABEL[document] ?? document;
                const article = document === 'CTe' ? 'o' : 'a';
                return (
                  <section
                    key={document}
                    className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6"
                    style={card}
                  >
                    <div>
                      <h2 className="text-xl font-semibold">
                        Para qual SVC vai {article} {doc} de cada estado
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed" style={dim}>
                        Quando a SEFAZ do estado ativa a contingência d{article} {doc}, a
                        autorização passa para um destes ambientes virtuais. O estado de cada um vem
                        da última coleta.
                      </p>
                      {svcs.map(({ svc, ufs: list }) => {
                        const always = list.filter((u) => svcAlwaysActive(document, u));
                        return (
                          always.length > 0 && (
                            <p key={svc} className="mt-1 text-sm leading-relaxed" style={dim}>
                              O {authorizerLabel(svc)} fica ativo por tempo indeterminado{' '}
                              {joinList(always.map(inUf))}.
                            </p>
                          )
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {svcs
                        .filter((s) => s.ufs.length > 0)
                        .map(({ svc, ufs: svcUfList }) => {
                          const state = details.data ? svcState(details.data, svc, document) : null;
                          const total = totals.find((s) => s.svc === svc)?.ufs.length ?? 0;
                          return (
                            <div
                              key={svc}
                              className="flex flex-col gap-3 rounded-xl p-4"
                              style={{ background: 'var(--surface-2)' }}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="font-display text-lg font-bold">
                                  {authorizerLabel(svc)}
                                </h3>
                                {state ? (
                                  <StateChip
                                    state={state}
                                    label={
                                      state === 'OPERATIONAL' ? 'Operando' : STATE_META[state].label
                                    }
                                  />
                                ) : (
                                  <span className="text-xs" style={dim}>
                                    Sem leitura agora
                                  </span>
                                )}
                              </div>
                              <p className="text-[13px]" style={dim}>
                                {AUTHORIZER_NAME[svc]}. Atende {total}{' '}
                                {total === 1 ? 'estado' : 'estados'} n{article} {doc}.
                              </p>
                              <UfChipLinks
                                ufs={svcUfList}
                                label={`Estados que usam o ${authorizerLabel(svc)} n${article} ${doc}`}
                              />
                            </div>
                          );
                        })}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="hidden lg:block" />
          )}

          <section
            className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6 lg:self-start"
            style={{
              ...card,
              background: 'color-mix(in srgb, var(--slow) 6%, var(--surface))',
              borderColor: 'color-mix(in srgb, var(--slow) 30%, var(--border))',
            }}
          >
            <h2 className="text-xl font-semibold">Antes de entrar em contingência</h2>
            <ol className="flex list-decimal flex-col gap-2.5 pl-5 text-sm leading-relaxed">
              {BEFORE_STEPS.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </section>
        </div>

        <section
          className="flex flex-col gap-3.5 rounded-2xl border p-5 sm:p-6 print:p-4"
          style={card}
        >
          <div>
            <h2 className="text-xl font-semibold">Estado de cada documento por UF</h2>
            <p className="mt-1 text-sm" style={dim}>
              Cada célula é o serviço de status daquele documento no estado, na última leitura.
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border print:overflow-visible">
            <table className="print-compact w-full text-left text-[13px]">
              <thead>
                <tr
                  className="text-xs font-bold uppercase tracking-wide"
                  style={{ ...dim, background: 'var(--surface-2)' }}
                >
                  <th
                    scope="col"
                    className="sticky left-0 bg-[var(--surface-2)] bg-clip-padding px-3.5 py-2.5"
                  >
                    Estado
                  </th>
                  {documents.map((d) => (
                    <th key={d} scope="col" className="px-2 py-2.5 normal-case">
                      {DOC_LABEL[d]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ufs.map((uf) => (
                  <tr key={uf} className="border-t">
                    {/* Fixa ao rolar de lado. O `bg-clip-padding` deixa à mostra o fio entre as linhas. */}
                    <th
                      scope="row"
                      className="sticky left-0 bg-[var(--surface)] bg-clip-padding px-3.5 py-2 font-semibold"
                    >
                      <a
                        href={pageHref({ kind: 'uf', uf })}
                        className="flex items-center gap-2.5 whitespace-nowrap hover:underline"
                        style={{ color: 'var(--text)' }}
                      >
                        <img
                          src={flagSrc(uf)}
                          alt=""
                          width={24}
                          height={17}
                          loading="lazy"
                          className="h-[17px] w-6 shrink-0 rounded-[3px] object-cover"
                          style={{ boxShadow: '0 0 0 1px var(--border)' }}
                        />
                        <span className="max-sm:sr-only">{UF_NAME[uf]}</span>
                        <span className="font-mono text-xs font-normal sm:hidden" style={dim}>
                          {uf}
                        </span>
                      </a>
                    </th>
                    {documents.map((d) => {
                      const service = matrix.get(cellKey(d, uf));
                      return (
                        <td key={d} className="px-2 py-2">
                          {service ? (
                            <StateChip state={service.state} />
                          ) : (
                            <span style={dim}>{status.data ? NO_DATA : '…'}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col gap-3.5">
          <div>
            <h2 className="text-xl font-semibold">Como emitir em contingência, por documento</h2>
            <p className="mt-1 text-sm leading-relaxed" style={dim}>
              Resumo das modalidades previstas nos manuais de cada documento. A ativação e os prazos
              seguem a legislação de cada estado.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {documents.map((d) => {
              const { note } = CONTINGENCY_MODES[d];
              const modes = contingencyModes(d, ufFilter === 'ALL' ? undefined : (ufFilter as UF));
              return (
                <li
                  key={d}
                  className="flex flex-col gap-2.5 rounded-2xl border p-[18px]"
                  style={card}
                >
                  <h3 className="font-display text-base font-bold">{DOC_LABEL[d]}</h3>
                  {modes.length === 0 && (
                    <span
                      className="self-start rounded-md px-2 py-0.5 text-xs font-semibold"
                      style={{ background: 'var(--surface-2)', ...dim }}
                    >
                      Sem modalidade mapeada
                    </span>
                  )}
                  {modes.map((m) => (
                    <div key={m.name} className="flex flex-col gap-1">
                      <span
                        className="self-start rounded-md px-2 py-0.5 text-xs font-semibold"
                        style={{
                          background: 'color-mix(in srgb, var(--link) 12%, var(--surface))',
                          color: 'var(--link)',
                        }}
                      >
                        {m.name}
                        {m.tpEmis && <span className="font-normal"> (tpEmis {m.tpEmis})</span>}
                      </span>
                      <p className="text-[13px] leading-relaxed" style={dim}>
                        <NoHyphenBreak>{m.description}</NoHyphenBreak>
                      </p>
                    </div>
                  ))}
                  {note && (
                    <p className="text-xs" style={dim}>
                      <NoHyphenBreak>{note}</NoHyphenBreak>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </main>

      <Footer />
    </div>
  );
}
