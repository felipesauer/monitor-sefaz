import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Shuffle } from 'lucide-react';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  POLL_INTERVAL_MS,
  useDetails,
  useHistorySeries,
  useStatusSnapshot,
} from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Kpi, KpiUnit } from '../components/Kpi.js';
import { Footer } from '../components/Footer.js';
import { UpdateInfo } from '../components/UpdateInfo.js';
import { NoScriptNotice } from '../components/NoScriptNotice.js';
import { UfChipLinks } from '../components/UfChipLinks.js';
import { STATE_META, stateTextColor } from '../components/serviceState.js';
import { AUTHORIZER_NAME, DOC_LABEL, UF_NAME, authorizerLabel } from '../lib/labels.js';
import { HOME, pageHref } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { formatDuration, formatTime } from '../lib/time.js';
import {
  CONTINGENCY_MODES,
  cellKey,
  contingencySince,
  nfeSvcUfs,
  serviceMatrix,
  servicesInContingency,
  svcState,
} from '../lib/contingency.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };

const UFS_BY_NAME: readonly UF[] = [...ALL_UFS].sort((a, b) =>
  (UF_NAME[a] ?? a).localeCompare(UF_NAME[b] ?? b, 'pt-BR')
);

/** Um serviço em contingência agora, com desde quando. */
function ContingencyRow({ service, since }: { service: ServiceStatusDTO; since: string | null }) {
  const sinceMs = since ? Date.parse(since) : NaN;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t py-2.5 text-sm">
      <span className="font-semibold">{DOC_LABEL[service.document] ?? service.document}</span>
      <a
        href={pageHref({ kind: 'uf', uf: service.uf as UF })}
        className="hover:underline"
        style={{ color: 'var(--link)' }}
      >
        SEFAZ-{service.uf}
      </a>
      <span style={dim}>via {authorizerLabel(service.authorizer)}</span>
      {!Number.isNaN(sinceMs) && (
        <span className="text-xs" style={dim}>
          desde {formatTime(sinceMs)} (há {formatDuration(Date.now() - sinceMs)})
        </span>
      )}
    </li>
  );
}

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
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const [docFilter, setDocFilter] = useState<string>('ALL');
  const [ufFilter, setUfFilter] = useState<string>('ALL');

  const status = useStatusSnapshot(paused ? false : POLL_INTERVAL_MS);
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

  const documents = docFilter === 'ALL' ? DOCUMENTS : DOCUMENTS.filter((d) => d === docFilter);
  const ufs = ufFilter === 'ALL' ? UFS_BY_NAME : UFS_BY_NAME.filter((u) => u === ufFilter);
  const svcs = nfeSvcUfs().map((s) => ({
    ...s,
    ufs: ufFilter === 'ALL' ? s.ufs : s.ufs.filter((u) => u === ufFilter),
  }));
  const showSvc = (docFilter === 'ALL' || docFilter === 'NFe') && svcs.some((s) => s.ufs.length);

  const select = 'rounded-md border px-2 py-1.5 text-sm';
  // No país todo, sem os filtros: é o número do topo.
  const inContingency = (status.data?.services ?? []).filter(
    (s) => s.state === 'CONTINGENCY'
  ).length;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header
        homeHref={pageHref(HOME)}
        currentTab="contingency"
        onToggleTheme={toggle}
        generatedAt={status.data?.generatedAt}
        refreshLabel={paused ? 'Atualização pausada' : 'Atualização automática'}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
        onRefresh={() => void queryClient.invalidateQueries()}
      />

      <PageHero
        eyebrow="Contingência"
        title="Contingência da SEFAZ por documento e estado"
        width="max-w-7xl"
        intro={
          <>
            Veja quais serviços estão operando em contingência agora, como está cada documento em
            cada UF, para qual SVC a NF-e de cada estado vai e como emitir em contingência a NF-e,
            NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e.
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Em contingência agora">
            {status.data ? (
              <>
                {inContingency}
                <KpiUnit> {inContingency === 1 ? 'serviço' : 'serviços'}</KpiUnit>
              </>
            ) : (
              '—'
            )}
          </Kpi>
          {nfeSvcUfs().map(({ svc, ufs }) => (
            <Kpi key={svc} label={`NF-e na ${authorizerLabel(svc)}`}>
              {ufs.length}
              <KpiUnit> estados</KpiUnit>
            </Kpi>
          ))}
          <Kpi label="Documentos acompanhados">{DOCUMENTS.length}</Kpi>
        </dl>
      </PageHero>

      <main className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6">
        <section
          className="flex flex-wrap items-end gap-3 rounded-2xl border p-4 sm:p-5"
          style={card}
        >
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
        </section>

        <section className="rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Shuffle className="h-4 w-4" style={{ color: 'var(--contingency)' }} />
            Em contingência agora
          </h2>
          <NoScriptNotice />
          {status.isLoading && (
            <p className="mt-3 text-sm" style={dim} aria-busy="true">
              Carregando o status ao vivo…
            </p>
          )}
          {status.isError && (
            <p className="mt-3 text-sm" style={{ color: 'var(--down)' }}>
              Não foi possível carregar o status. Tente novamente.
            </p>
          )}
          {status.data &&
            (active.length > 0 ? (
              <ul className="mt-2">
                {active.map((s) => (
                  <ContingencyRow
                    key={s.id}
                    service={s}
                    since={contingencySince(series.data?.[s.id])}
                  />
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm" style={dim}>
                Nenhum serviço {docFilter === 'ALL' && ufFilter === 'ALL' ? '' : 'do filtro '}
                está em contingência na última leitura.
              </p>
            ))}
          {status.data && (
            <div className="mt-3">
              <UpdateInfo
                generatedAt={status.data.generatedAt}
                refreshIntervalMs={POLL_INTERVAL_MS}
              />
            </div>
          )}
        </section>

        {showSvc && (
          <section className="rounded-2xl border p-5 sm:p-6" style={card}>
            <h2 className="text-lg font-semibold">Para qual SVC vai a NF-e de cada estado</h2>
            <p className="mt-1 text-sm leading-relaxed" style={dim}>
              Quando a SEFAZ ativa a contingência da NF-e, a emissão passa para o ambiente virtual
              de contingência do estado. O estado de cada SVC vem do details.json da coleta.
            </p>
            <div className="mt-3 flex flex-col gap-4">
              {svcs
                .filter((s) => s.ufs.length > 0)
                .map(({ svc, ufs: svcUfs }) => {
                  const state = details.data ? svcState(details.data, svc) : null;
                  const meta = state ? STATE_META[state] : null;
                  return (
                    <div key={svc}>
                      <h3 className="text-sm font-semibold">
                        {authorizerLabel(svc)}{' '}
                        <span className="font-normal" style={dim}>
                          {AUTHORIZER_NAME[svc]}
                        </span>
                      </h3>
                      <p className="mb-2 mt-0.5 text-xs" style={dim}>
                        {meta ? (
                          <>
                            Agora:{' '}
                            <span style={{ color: stateTextColor(meta.color) }}>{meta.label}</span>
                          </>
                        ) : (
                          'Sem leitura do estado agora.'
                        )}
                      </p>
                      <UfChipLinks
                        ufs={svcUfs}
                        label={`Estados que usam o ${authorizerLabel(svc)}`}
                      />
                    </div>
                  );
                })}
            </div>
          </section>
        )}

        <section className="rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="text-lg font-semibold">Estado de cada documento por UF</h2>
          <p className="mt-1 text-xs" style={dim}>
            O estado do serviço de status de cada documento em cada UF, na última leitura.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr style={dim}>
                  <th scope="col" className="py-1.5 pr-3 font-semibold">
                    UF
                  </th>
                  {documents.map((d) => (
                    <th key={d} scope="col" className="px-2 py-1.5 font-semibold">
                      {DOC_LABEL[d]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ufs.map((uf) => (
                  <tr key={uf} className="border-t">
                    <th scope="row" className="py-1.5 pr-3 font-semibold">
                      <a
                        href={pageHref({ kind: 'uf', uf })}
                        className="hover:underline"
                        style={{ color: 'var(--link)' }}
                      >
                        {uf}
                      </a>
                    </th>
                    {documents.map((d) => {
                      const service = matrix.get(cellKey(d, uf));
                      const meta = service ? STATE_META[service.state] : null;
                      return (
                        <td key={d} className="px-2 py-1.5">
                          {meta ? (
                            <span
                              className="whitespace-nowrap font-semibold"
                              style={{ color: stateTextColor(meta.color) }}
                            >
                              {meta.label}
                            </span>
                          ) : (
                            <span style={dim}>{status.data ? '—' : '…'}</span>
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

        <section className="rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="text-lg font-semibold">Como emitir em contingência, por documento</h2>
          <p className="mt-1 text-sm leading-relaxed" style={dim}>
            Resumo das modalidades previstas nos manuais de cada documento. A ativação e os prazos
            seguem a legislação de cada estado.
          </p>
          <div className="mt-3 flex flex-col gap-4">
            {documents.map((d) => {
              const { modes, note } = CONTINGENCY_MODES[d];
              return (
                <div key={d}>
                  <h3 className="text-sm font-semibold">{DOC_LABEL[d]}</h3>
                  {modes.length > 0 && (
                    <ul className="mt-1 flex flex-col gap-1.5 text-sm leading-relaxed">
                      {modes.map((m) => (
                        <li key={m.name}>
                          <strong>{m.name}</strong>
                          {m.tpEmis && <span style={dim}> (tpEmis {m.tpEmis})</span>}:{' '}
                          {m.description}
                        </li>
                      ))}
                    </ul>
                  )}
                  {note && (
                    <p className="mt-1 text-xs" style={dim}>
                      {note}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
