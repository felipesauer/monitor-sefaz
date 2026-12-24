import { useMemo } from 'react';
import { DocumentType, type UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { POLL_INTERVAL_MS, useIncidentArchive, useStatusSnapshot } from '../hooks/useStatus.js';
import { useNow } from '../hooks/useNow.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Footer } from '../components/Footer.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { IncidentList } from '../components/IncidentList.js';
import { UfChipLinks } from '../components/UfChipLinks.js';
import { NoScriptNotice } from '../components/NoScriptNotice.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { missingFileText } from '../lib/selfHost.js';
import { MaintenanceBanners } from '../components/MaintenanceNotice.js';
import { UpdateInfo } from '../components/UpdateInfo.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { needsAttention, STATE_META, STATE_SEVERITY } from '../components/serviceState.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import { ARCHIVE_DAYS, archiveWithLiveStatus, incidentPeriod } from '../lib/incidentArchive.js';
import {
  AUTHORIZER_NAME,
  DOC_LABEL,
  NO_DATA,
  authorizerLabel,
  formatLatency,
} from '../lib/labels.js';
import { formatDay, isStale } from '../lib/time.js';
import {
  CONTINGENCY,
  HOME,
  INCIDENTS,
  VIRTUAL_AUTHORIZERS,
  authorizerPage,
  pageHref,
  type VirtualAuthorizer,
} from '../lib/pages.js';
import { SVC_TP_EMIS, authorizerContingency, authorizerCoverage } from '../lib/ufFacts.js';

/** Quem mantém cada ambiente virtual, para a apresentação da página. */
const KEEPER: Record<VirtualAuthorizer, string> = {
  SVRS: 'mantido pela Receita Estadual do Rio Grande do Sul',
  SVAN: 'mantido no Ambiente Nacional da Receita Federal',
  SVSP: 'mantido pela SEFAZ de São Paulo',
};

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
const link = { color: 'var(--link)' };

const DAY_MS = 86_400_000;

function worst(services: readonly ServiceStatusDTO[]): ServiceStateValue | null {
  let found: ServiceStateValue | null = null;
  for (const s of services) {
    if (!found || STATE_SEVERITY[s.state] > STATE_SEVERITY[found]) found = s.state;
  }
  return found;
}

function medianLatency(services: readonly ServiceStatusDTO[]): number | null {
  const values = services
    .map((s) => s.latencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!values.length) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid]! : Math.round((values[mid - 1]! + values[mid]!) / 2);
}

function latencyText(ms: number | null): string {
  if (ms === null) return NO_DATA;
  const { value, unit } = formatLatency(ms);
  return unit ? `${value} ${unit}` : value;
}

/** "NF-e, NFC-e e CT-e". */
function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/**
 * Página de um ambiente virtual (SVRS, SVAN, SVSP): o que ele autoriza e para
 * quais estados, como está agora, as quedas dos últimos 90 dias e para onde vão
 * os estados dele quando a SEFAZ ativa a contingência. Quando um desses cai,
 * todos os estados que ele atende ficam sem o documento ao mesmo tempo.
 */
export function AuthorizerPage({ code }: { code: VirtualAuthorizer }) {
  const { toggle } = useTheme();
  const status = useStatusSnapshot(POLL_INTERVAL_MS);
  const archive = useIncidentArchive();

  const label = authorizerLabel(code);
  const coverage = useMemo(() => authorizerCoverage(code), [code]);
  const allUfs = useMemo(() => new Set(coverage.flatMap((c) => c.ufs)), [coverage]);
  const docNames = coverage.map((c) => DOC_LABEL[c.document] ?? c.document);

  const services = useMemo(
    () => (status.data?.services ?? []).filter((s) => s.authorizer === code),
    [status.data, code]
  );
  const byId = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  const archived = useMemo(
    () => archiveWithLiveStatus(archive.data, status.data),
    [archive.data, status.data]
  );
  const now = archived ? Date.parse(archived.updatedAt) : 0;
  const period = incidentPeriod(archived);
  const incidents = useMemo(
    () =>
      archived && now > 0
        ? incidentsFromArchive(archived).filter(
            (i) =>
              i.authorizer === code &&
              (i.end ?? Number.POSITIVE_INFINITY) >= now - ARCHIVE_DAYS * DAY_MS
          )
        : [],
    [archived, now, code]
  );
  const lastStart = incidents.reduce<number | null>(
    (m, i) => (m === null || i.start > m ? i.start : m),
    null
  );

  const loading = !status.data && !status.isError;
  const clock = useNow();
  const stale = !!status.data && isStale(Date.parse(status.data.generatedAt), clock);
  const current = worst(services);
  const troubled = services.filter((s) => needsAttention(s.state));
  const unread = services.filter((s) => s.state === 'ERROR').length;
  const nfe = authorizerContingency(code, DocumentType.NFe);
  const cte = authorizerContingency(code, DocumentType.CTe);
  const others = VIRTUAL_AUTHORIZERS.filter((c) => c !== code);

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} onToggleTheme={toggle} />

      <PageHero
        eyebrow={label}
        title={`${label} fora do ar? Status da ${AUTHORIZER_NAME[code]}`}
        intro={
          <>
            O {label} é um ambiente virtual {KEEPER[code]}. Ele autoriza {joinList(docNames)} de{' '}
            {allUfs.size === 1
              ? `1 estado que não tem autorizador próprio ${docNames.length === 1 ? 'nesse documento' : 'nesses documentos'}. Quando ele cai, esse estado fica sem ${docNames.length === 1 ? 'o documento' : 'os documentos'}.`
              : `${allUfs.size} estados que não têm autorizador próprio ${docNames.length === 1 ? 'nesse documento' : 'nesses documentos'}. Quando ele cai, todos esses estados ficam sem o documento ao mesmo tempo.`}
          </>
        }
      >
        <KpiStrip>
          <Kpi
            label={stale ? 'Na última leitura' : 'Agora'}
            small
            text
            loading={loading}
            tone={
              current === null
                ? undefined
                : current === 'OPERATIONAL'
                  ? 'ok'
                  : current === 'DOWN'
                    ? 'bad'
                    : 'warn'
            }
            context={
              services.length > 0 ? (
                <span>
                  {troubled.length > 0
                    ? `${troubled.length} de ${services.length} serviços com problema`
                    : unread > 0
                      ? `${unread} de ${services.length} serviços sem leitura`
                      : services.length === 1
                        ? 'O único serviço está no ar'
                        : `Os ${services.length} serviços no ar`}
                </span>
              ) : null
            }
          >
            {current ? STATE_META[current].label : NO_DATA}
          </Kpi>
          <Kpi
            label="Estados atendidos"
            context={
              <span>
                em {coverage.length} {coverage.length === 1 ? 'documento' : 'documentos'}
              </span>
            }
          >
            {allUfs.size}
          </Kpi>
          <Kpi
            label={`Quedas ${period}`}
            loading={!archive.data && !archive.isError}
            tone={archived ? (incidents.length === 0 ? 'ok' : undefined) : undefined}
            context={
              archived ? (
                <span>
                  {lastStart === null ? 'Nenhuma registrada' : `Última em ${formatDay(lastStart)}`}
                </span>
              ) : null
            }
          >
            {archived ? incidents.length : NO_DATA}
          </Kpi>
          <Kpi
            label="Tempo de resposta"
            loading={loading}
            context={<span>Mediana da última leitura</span>}
          >
            {latencyText(medianLatency(services))}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6"
      >
        {code === 'SVRS' && <MaintenanceBanners documents={coverage.map((c) => c.document)} />}
        <section
          aria-labelledby="agora-titulo"
          className="rounded-2xl border p-5 sm:p-6"
          style={card}
        >
          <h2 id="agora-titulo" className="mb-3 text-xl font-semibold">
            {stale ? 'Na última leitura, por documento' : 'Agora, por documento'}
          </h2>
          {status.data && (
            <div className="mb-3">
              <UpdateInfo generatedAt={status.data.generatedAt} />
            </div>
          )}
          <NoScriptNotice />
          {loading && <SkeletonLines lines={coverage.length} label={`Carregando o ${label}…`} />}
          <LoadNotice query={status} what="o status" />
          {status.data && (
            <ul className="flex flex-col divide-y" style={{ borderColor: 'var(--border)' }}>
              {coverage.map(({ document, ufs }) => {
                const docServices = ufs
                  .map((uf) => byId.get(`${document}:${uf}`))
                  .filter((s): s is ServiceStatusDTO => !!s);
                const state = worst(docServices);
                const bad = docServices.filter((s) => needsAttention(s.state)).map((s) => s.uf);
                return (
                  <li
                    key={document}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="font-semibold">{DOC_LABEL[document]}</span>
                      <span className="text-xs" style={dim}>
                        {ufs.length} {ufs.length === 1 ? 'estado' : 'estados'}
                        {docServices.length > 0 && (
                          <> · {latencyText(medianLatency(docServices))}</>
                        )}
                        {bad.length > 0 && bad.length < docServices.length && (
                          <> · com problema: {bad.join(', ')}</>
                        )}
                      </span>
                    </span>
                    {state ? (
                      <StatusBadge state={state} />
                    ) : (
                      <span className="text-xs" style={dim}>
                        Sem leitura agora
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="estados-titulo"
          className="rounded-2xl border p-5 sm:p-6"
          style={card}
        >
          <h2 id="estados-titulo" className="text-xl font-semibold">
            Estados que o {label} atende
          </h2>
          <p className="mt-1 text-sm" style={dim}>
            Cada estado leva à página dele, com a bolinha da última leitura.
          </p>
          <div className="mt-4 flex flex-col gap-4">
            {coverage.map(({ document, ufs }) => (
              <div key={document} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">
                  {DOC_LABEL[document]}{' '}
                  <span className="font-normal" style={dim}>
                    ({ufs.length})
                  </span>
                </h3>
                <UfChipLinks
                  ufs={ufs}
                  label={`Estados com ${DOC_LABEL[document]} no ${label}`}
                  stateOf={
                    status.data ? (uf: UF) => byId.get(`${document}:${uf}`)?.state : undefined
                  }
                />
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <section className="rounded-2xl border p-5 sm:p-6" style={card}>
            <h2 className="mb-3 text-xl font-semibold">Últimas quedas do {label}</h2>
            {!archive.data && !archive.isError && (
              <SkeletonLines lines={3} label="Carregando as ocorrências…" />
            )}
            <LoadNotice query={archive} what="as ocorrências" />
            {archive.data && !archived && (
              <p className="text-sm" style={dim}>
                {missingFileText(
                  'As ocorrências não estão disponíveis',
                  'O arquivo de ocorrências começa a ser gravado na próxima coleta.'
                )}
              </p>
            )}
            {archived && (
              <IncidentList
                incidents={incidents}
                showService
                recordLinks
                now={now}
                stale={isStale(now, clock)}
                limit={10}
                emptyText={`Nenhuma queda do ${label} registrada ${period}.`}
              />
            )}
            <p className="mt-3 text-sm">
              <a href={pageHref(INCIDENTS)} className="hover:underline" style={link}>
                Ver todas as ocorrências
              </a>
            </p>
          </section>

          <section
            className="rounded-2xl border p-5 sm:p-6"
            style={{
              background: 'color-mix(in srgb, var(--slow) 6%, var(--surface))',
              borderColor: 'color-mix(in srgb, var(--slow) 30%, var(--border))',
              boxShadow: 'var(--shadow)',
            }}
          >
            <h2 className="text-xl font-semibold">Quando o {label} cai</h2>
            <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed">
              {[
                { document: DocumentType.NFe, groups: nfe },
                { document: DocumentType.CTe, groups: cte },
              ].map(({ document, groups }) =>
                groups.map(({ svc, ufs }) => (
                  <li key={`${document}-${svc}`}>
                    <strong>
                      {DOC_LABEL[document]} de {joinList(ufs)}:
                    </strong>{' '}
                    numa paralisação longa, a SEFAZ ativa o {authorizerLabel(svc)} (tpEmis{' '}
                    {SVC_TP_EMIS[document]?.[svc]}).
                  </li>
                ))
              )}
              {coverage.some((c) => c.document === DocumentType.NFCe) && (
                <li>
                  <strong>NFC-e:</strong> não usa SVC. A saída é a contingência off-line (tpEmis 9),
                  com a transmissão assim que o serviço voltar.
                </li>
              )}
              {coverage.some((c) => c.document === DocumentType.MDFe) && (
                <li>
                  <strong>MDF-e:</strong> não usa SVC. A saída é a emissão off-line, com a
                  transmissão assim que o serviço voltar.
                </li>
              )}
              <li>
                Com o serviço só instável, espere alguns minutos e reenvie. Não cancele nem reemita
                a nota por causa da demora.
              </li>
            </ul>
            <p className="mt-3 text-sm">
              <a
                href={pageHref(CONTINGENCY)}
                className="font-semibold hover:underline"
                style={link}
              >
                Guia completo de contingência
              </a>
            </p>
          </section>
        </div>

        <section className="rounded-2xl border p-5 sm:p-6" style={card}>
          <h2 className="text-lg font-semibold">Os outros ambientes virtuais</h2>
          <p className="mt-2 text-sm leading-relaxed" style={dim}>
            Os estados com autorizador próprio (como SP, MG e MT na NF-e) aparecem na página de cada
            estado.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {others.map((other) => (
              <li key={other}>
                <a
                  href={pageHref(authorizerPage(other))}
                  className="inline-flex min-h-9 flex-wrap items-center gap-x-2 rounded-lg border px-3 text-sm font-semibold hover:underline"
                  style={{ borderColor: 'var(--border)', ...link }}
                >
                  {authorizerLabel(other)}
                  <span className="font-normal" style={dim}>
                    {AUTHORIZER_NAME[other]}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <Footer />
    </div>
  );
}
