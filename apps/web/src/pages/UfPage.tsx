import { useMemo, useState } from 'react';
import { ALL_UFS, DocumentType, type AuthorizerCode, type UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  POLL_INTERVAL_MS,
  useHistorySeries,
  useBrazilLatency,
  useIncidentArchive,
  useStatusSnapshot,
  useUptimeDaily,
} from '../hooks/useStatus.js';
import { useNow } from '../hooks/useNow.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { UfHero } from '../components/UfHero.js';
import { PushToggle } from '../components/PushToggle.js';
import { UfDocCards } from '../components/UfDocCards.js';
import { CopyLinkButton } from '../components/CopyLinkButton.js';
import { ServiceDetailPanel } from '../components/ServiceDetailPanel.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { NoScriptNotice } from '../components/NoScriptNotice.js';
import { Footer } from '../components/Footer.js';
import { MonthlyUptimeTable } from '../components/MonthlyUptimeTable.js';
import { MaintenanceBanners } from '../components/MaintenanceNotice.js';
import { IncidentList } from '../components/IncidentList.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import { BrazilLatencyCard } from '../components/BrazilLatencyCard.js';
import {
  ARCHIVE_DAYS,
  archiveWithLiveStatus,
  filterIncidents,
  incidentPeriod,
} from '../lib/incidentArchive.js';
import { feedPath } from '../lib/feed.js';
import { ButtonLink } from '../components/ButtonLink.js';
import { UfChipLinks } from '../components/UfChipLinks.js';
import { STATE_SEVERITY } from '../components/serviceState.js';
import {
  AUTHORIZER_NAME,
  DOC_DESCRIPTION,
  DOC_LABEL,
  UF_NAME,
  authorizerLabel,
  inUf,
  ofUf,
} from '../lib/labels.js';
import { documentsWithoutStatus } from '../lib/coverage.js';
import {
  CONTINGENCY,
  HOME,
  INCIDENTS,
  authorizerPage,
  isVirtualAuthorizer,
  pageHref,
} from '../lib/pages.js';
import {
  cteContingency,
  DOCUMENTS,
  epecBlocked,
  nfeContingency,
  SVC_TP_EMIS,
  svcAlwaysActive,
  ufAuthorizations,
  ufsSharingAuthorizer,
  documentsBy,
} from '../lib/ufFacts.js';
import { isStale } from '../lib/time.js';
import { ALL_DOC_NAMES, DocNames, NoHyphenBreak } from '../components/DocNames.js';
import { collectedFileHref } from '../lib/selfHost.js';

/** Quem mais cai junto quando o autorizador da NF-e da UF cai. */
function NfeSharing({ uf }: { uf: UF }) {
  const nfe = ufAuthorizations(uf).find((a) => a.document === DocumentType.NFe);
  if (!nfe) return null;
  if (nfe.own) {
    // Só o fato do catalog: "não cai junto com ninguém" seria prometer demais, a
    // SEFAZ-RS, por exemplo, responde no mesmo host do SVRS.
    return (
      <>
        A NF-e {ofUf(uf)} é autorizada pela própria SEFAZ-{uf}, e não por um ambiente virtual como o
        SVRS, que atende vários estados de uma vez.
      </>
    );
  }
  const label = authorizerLabel(nfe.authorizer);
  const others = ufsSharingAuthorizer(DocumentType.NFe, uf);
  if (others.length === 0) {
    return (
      <>
        A NF-e {ofUf(uf)} é autorizada pelo {label}, que não atende outros estados.
      </>
    );
  }
  return (
    <>
      A NF-e {ofUf(uf)} é autorizada pelo {label}, que atende também outros {others.length}{' '}
      {others.length > 1 ? 'estados' : 'estado'}. Quando o {label} cai, todos eles ficam sem NF-e ao
      mesmo tempo.
    </>
  );
}

/**
 * O que fazer na NF-e quando a SEFAZ da UF cai. No PR e na PB o EPEC é
 * rejeitado, e no PR o SVC já fica ativo: o conselho comum estaria errado ali.
 */
function NfeFallback({ uf, svc }: { uf: UF; svc: AuthorizerCode }) {
  const label = authorizerLabel(svc);
  const tpEmis = SVC_TP_EMIS[DocumentType.NFe]?.[svc];
  const fsda = (
    <>
      <span className="whitespace-nowrap">FS-DA</span> (formulário de segurança)
    </>
  );
  const blocked = epecBlocked(DocumentType.NFe, uf);
  if (svcAlwaysActive(DocumentType.NFe, uf)) {
    return (
      <>
        O {label} fica ativo por tempo indeterminado: se a SEFAZ-{uf} não autorizar, emita por ele
        (tpEmis {tpEmis}), sem esperar um aviso.{' '}
        {blocked ? 'O EPEC não é aceito no estado: a' : 'A'} outra saída é o {fsda}.
      </>
    );
  }
  return (
    <>
      Numa paralisação longa, a SEFAZ ativa a emissão pelo {label} (tpEmis {tpEmis}): acompanhe o
      aviso e ajuste o emissor. Sem SVC ativo,{' '}
      {blocked ? (
        <>a saída é o {fsda}: o EPEC não é aceito no estado.</>
      ) : (
        <>dá para emitir em EPEC (registro prévio da nota) ou {fsda}.</>
      )}
    </>
  );
}

/**
 * Página de uma UF: status ao vivo dos oito documentos no estado, mais o que
 * não depende de JS: quem autoriza cada documento, o que fazer quando a
 * SEFAZ cai e links para as outras UFs. É ela que responde a buscas como
 * "sefaz sp fora do ar", que a home, genérica, não alcança.
 */
export function UfPage({ uf }: { uf: UF }) {
  const { toggle } = useTheme();
  const [selected, setSelected] = useState<ServiceStatusDTO | null>(null);

  // O mesmo snapshot da home, filtrado aqui: o Worker ignora ?uf= e coleta
  // tudo de qualquer jeito, e repetir a URL aproveita o cache HTTP.
  const refresh = POLL_INTERVAL_MS;
  const status = useStatusSnapshot(refresh);
  const series = useHistorySeries();
  const uptimeDaily = useUptimeDaily();
  const archive = useIncidentArchive();
  const brazilLatency = useBrazilLatency();
  const clock = useNow();
  const archived = useMemo(
    () => archiveWithLiveStatus(archive.data, status.data),
    [archive.data, status.data]
  );
  const archiveNow = archived ? Date.parse(archived.updatedAt) : 0;
  const ufIncidents = useMemo(
    () =>
      archived && archiveNow > 0
        ? filterIncidents(incidentsFromArchive(archived, 0, uf), {
            since: archiveNow - ARCHIVE_DAYS * 86_400_000,
          })
        : [],
    [archived, archiveNow, uf]
  );

  const period = incidentPeriod(archived);

  const services = useMemo(
    () =>
      (status.data?.services ?? [])
        .filter((s) => s.uf === uf)
        .sort((a, b) => DOCUMENTS.indexOf(a.document) - DOCUMENTS.indexOf(b.document)),
    [status.data, uf]
  );
  // Uma parada do SVRS só interessa aqui nos documentos que ele autoriza neste estado.
  const svrsDocuments = useMemo(() => documentsBy('SVRS', uf), [uf]);
  // O pior estado de cada UF agora, para a bolinha dos "outros estados".
  const worstByUf = useMemo(() => {
    const worst = new Map<string, ServiceStateValue>();
    for (const s of status.data?.services ?? []) {
      const cur = worst.get(s.uf);
      if (!cur || STATE_SEVERITY[s.state] > STATE_SEVERITY[cur]) worst.set(s.uf, s.state);
    }
    return worst;
  }, [status.data]);
  const selectedLive = selected ? (services.find((s) => s.id === selected.id) ?? selected) : null;

  // Só depois de o snapshot chegar: no HTML pré-renderizado ele ainda não existe,
  // e marcar tudo como "sem fonte" seria mentira.
  const withoutStatus = useMemo(
    () =>
      status.data ? documentsWithoutStatus(status.data.services, uf) : new Set<DocumentType>(),
    [status.data, uf]
  );

  const sefaz = `SEFAZ-${uf}`;
  const svc = nfeContingency(uf);
  const cteSvc = cteContingency(uf);
  // A última queda é a que começou por último; sem o arquivo ainda, fica em aberto.
  const lastIncidentAt =
    archived && archiveNow > 0
      ? ufIncidents.reduce<number | null>((m, i) => (m === null || i.start > m ? i.start : m), null)
      : undefined;
  const lastIncident =
    lastIncidentAt == null ? null : (ufIncidents.find((i) => i.start === lastIncidentAt) ?? null);
  const nfeAuth = ufAuthorizations(uf).find((a) => a.document === DocumentType.NFe);
  const nfeSharing = nfeAuth && !nfeAuth.own ? ufsSharingAuthorizer(DocumentType.NFe, uf) : [];
  const homeHref = pageHref(HOME);

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={homeHref} onToggleTheme={toggle} generatedAt={status.data?.generatedAt} />

      <UfHero
        uf={uf}
        breadcrumb={
          <nav aria-label="Caminho" className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
            <a
              href={homeHref}
              className="underline decoration-1 underline-offset-2"
              style={{ color: 'var(--link)' }}
            >
              Painel
            </a>
            <span aria-hidden="true"> / </span>
            <a
              href={`${homeHref}#todos-os-estados`}
              className="underline decoration-1 underline-offset-2"
              style={{ color: 'var(--link)' }}
            >
              Estados
            </a>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">{UF_NAME[uf] ?? uf}</span>
          </nav>
        }
        intro={
          <>
            A SEFAZ {ofUf(uf)} está fora do ar ou instável? Acompanhe ao vivo a disponibilidade da{' '}
            <DocNames names={ALL_DOC_NAMES} /> {inUf(uf)}, com o status lido das fontes públicas da
            SEFAZ (sem certificado digital) e atualizado a cada 5 minutos. Quando um documento não
            tem leitura no estado, a tabela abaixo avisa.
          </>
        }
        services={services}
        loading={!status.data && !status.isError}
        error={!status.data && status.isError}
        generatedAt={status.data?.generatedAt}
        lastIncidentAt={lastIncidentAt}
        lastIncident={lastIncident}
        lastIncidentUnknown={!archive.isPending && archiveNow <= 0}
        incidentPeriod={period}
        series={series.data}
        now={archiveNow}
        nfeContingency={svc}
        nfeContingencyAlwaysActive={svcAlwaysActive(DocumentType.NFe, uf)}
        actions={
          <>
            <CopyLinkButton label="Copiar link do estado" />
            <ButtonLink href="#avisos">Alertar quando o {uf} cair</ButtonLink>
          </>
        }
      />

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6"
      >
        <MaintenanceBanners documents={svrsDocuments} />
        <section aria-labelledby="docs-title" className="flex flex-col gap-3.5">
          <h2 id="docs-title" className="text-xl font-semibold">
            Documentos
          </h2>
          <NoScriptNotice />
          <LoadNotice query={status} what="o status" />
          {status.isLoading && (
            <UfDocCards loading documents={DOCUMENTS} services={[]} onSelect={() => {}} />
          )}
          {status.data &&
            (services.length > 0 ? (
              <UfDocCards
                documents={DOCUMENTS}
                services={services}
                series={series.data ?? {}}
                daily={uptimeDaily.data}
                onSelect={setSelected}
              />
            ) : (
              <p className="py-10 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
                A última leitura não trouxe serviços {ofUf(uf)}.
              </p>
            ))}
        </section>

        <div id="avisos" className="scroll-mt-20">
          <PushToggle uf={uf} />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
          {(archiveNow > 0 || archive.isError) && (
            <section
              className="rounded-2xl border p-5 sm:p-6"
              style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
            >
              <h2 className="mb-3 text-xl font-semibold">Últimas ocorrências {ofUf(uf)}</h2>
              <LoadNotice query={archive} what="as ocorrências" className="mb-3" />
              {archiveNow > 0 && (
                <IncidentList
                  incidents={ufIncidents}
                  showService
                  recordLinks
                  now={archiveNow}
                  stale={isStale(archiveNow, clock)}
                  limit={10}
                  emptyText={`Nenhuma queda registrada ${period} ${inUf(uf)}.`}
                />
              )}
              <p className="mt-3 text-sm">
                <a
                  href={`${pageHref(INCIDENTS)}?uf=${uf}`}
                  className="hover:underline"
                  style={{ color: 'var(--link)' }}
                >
                  Ver todas as ocorrências {ofUf(uf)}
                </a>
              </p>
            </section>
          )}

          <section
            id="o-que-fazer"
            className="scroll-mt-20 rounded-2xl border p-5 sm:p-6"
            style={{
              background: 'color-mix(in srgb, var(--slow) 6%, var(--surface))',
              borderColor: 'color-mix(in srgb, var(--slow) 30%, var(--border))',
              boxShadow: 'var(--shadow)',
            }}
          >
            <h2 className="text-xl font-semibold">O que fazer quando a {sefaz} cai</h2>
            <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed">
              <li>
                <strong>Confirme se o problema é da SEFAZ.</strong> Se o status acima está verde, a
                falha tende a estar no certificado digital, na conexão ou no emissor.
              </li>
              <li>
                <strong>Instabilidade costuma passar rápido.</strong> Com o serviço instável (cStat
                108), espere alguns minutos e reenvie. Não cancele nem reemita a nota por causa da
                demora: isso pode gerar duplicidade.
              </li>
              {svc && (
                <li>
                  <strong>
                    Na NF-e, a contingência {ofUf(uf)} é o {authorizerLabel(svc)}.
                  </strong>{' '}
                  <NfeFallback uf={uf} svc={svc} />
                </li>
              )}
              <li>
                <strong>A NFC-e não usa SVC.</strong> A saída é a contingência{' '}
                <span className="whitespace-nowrap">off-line</span> (tpEmis 9): emita e transmita as
                notas assim que o serviço voltar, dentro do prazo da legislação {ofUf(uf)}.
              </li>
              {cteSvc && (
                <li>
                  <strong>
                    No CT-e, a contingência {ofUf(uf)} é o {authorizerLabel(cteSvc)}
                  </strong>{' '}
                  (tpEmis {SVC_TP_EMIS[DocumentType.CTe]?.[cteSvc]}), quando a SEFAZ a ativa. Sem
                  SVC ativo, o CT-e sai em EPEC ou <span className="whitespace-nowrap">FS-DA</span>.
                </li>
              )}
              <li>
                <strong>O MDF-e não usa SVC:</strong>{' '}
                <NoHyphenBreak>
                  a saída é a emissão off-line, com a transmissão assim que o serviço voltar.
                </NoHyphenBreak>
              </li>
            </ol>
            <p className="mt-3 text-sm leading-relaxed">
              Para saber quando a {sefaz} cair ou voltar, assine o{' '}
              <a
                className="hover:underline"
                href={collectedFileHref(feedPath(uf))}
                type="application/rss+xml"
                style={{ color: 'var(--link)' }}
              >
                RSS das ocorrências {ofUf(uf)}
              </a>{' '}
              num leitor de RSS ou no Slack.
            </p>
            <p className="mt-3 text-sm">
              <a
                href={pageHref(CONTINGENCY)}
                className="font-semibold hover:underline"
                style={{ color: 'var(--link)' }}
              >
                Guia completo de contingência
              </a>
            </p>
          </section>
        </div>

        {status.data && <BrazilLatencyCard uf={uf} services={services} file={brazilLatency.data} />}

        {uptimeDaily.data && (
          <MonthlyUptimeTable uf={uf} daily={uptimeDaily.data} documents={DOCUMENTS} />
        )}

        <section
          className="rounded-2xl border p-5 sm:p-6"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
        >
          <h2 className="text-lg font-semibold">Quem autoriza os documentos fiscais {ofUf(uf)}</h2>
          <table className="mt-3 w-full text-left text-sm">
            <thead className="hidden sm:table-header-group">
              <tr className="text-xs uppercase tracking-wide" style={{ color: 'var(--text-dim)' }}>
                <th scope="col" className="pb-2 pr-4 font-semibold">
                  Documento
                </th>
                <th scope="col" className="pb-2 font-semibold">
                  Autorizador
                </th>
              </tr>
            </thead>
            <tbody>
              {ufAuthorizations(uf).map(({ document, authorizer, own }) => (
                <tr key={document} className="block border-t py-2.5 align-top sm:table-row sm:py-0">
                  <th scope="row" className="block pr-4 font-normal sm:table-cell sm:py-2.5">
                    <span className="font-semibold">{DOC_LABEL[document]}</span>
                    <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-dim)' }}>
                      {DOC_DESCRIPTION[document]}
                    </span>
                  </th>
                  <td className="mt-1.5 block sm:mt-0 sm:table-cell sm:py-2.5">
                    {isVirtualAuthorizer(authorizer) ? (
                      <a
                        href={pageHref(authorizerPage(authorizer))}
                        className="font-mono font-semibold hover:underline"
                        style={{ color: 'var(--link)' }}
                      >
                        {authorizerLabel(authorizer)}
                      </a>
                    ) : (
                      <span className="font-mono font-semibold">{authorizerLabel(authorizer)}</span>
                    )}
                    <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-dim)' }}>
                      {own ? 'Autorizador próprio do estado' : AUTHORIZER_NAME[authorizer]}
                    </span>
                    {withoutStatus.has(document) && (
                      <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-dim)' }}>
                        Sem leitura de status para este documento no estado.
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
            <NfeSharing uf={uf} />
          </p>
          {nfeSharing.length > 0 && (
            <div className="mt-3">
              <UfChipLinks ufs={nfeSharing} label="Estados que dividem o autorizador da NF-e" />
            </div>
          )}
        </section>

        <section
          className="rounded-2xl border p-5 sm:p-6"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
        >
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold">A SEFAZ nos outros estados</h2>
            <a
              href={`${homeHref}#todos-os-estados`}
              className="text-sm font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
            >
              Ver o painel completo
            </a>
          </div>
          <UfChipLinks
            ufs={ALL_UFS.filter((u) => u !== uf)}
            label="Status da SEFAZ nos outros estados"
            stateOf={(u) => worstByUf.get(u)}
          />
        </section>
      </main>

      <Footer />

      {selectedLive && (
        <ServiceDetailPanel service={selectedLive} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
