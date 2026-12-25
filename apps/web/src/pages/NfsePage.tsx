import { ExternalLink, Info, Rss } from 'lucide-react';
import type { NfseFileDTO, NfseIncidentDTO, NfseServiceDTO } from '@monitor-sefaz/contracts';
import { useMonthlyReports, useNfse } from '../hooks/useStatus.js';
import { useNow } from '../hooks/useNow.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Footer } from '../components/Footer.js';
import { PushToggle } from '../components/PushToggle.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { collectedFileHref, missingFileText } from '../lib/selfHost.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { NfseMonth } from '../components/NfseMonth.js';
import { NfseMunicipalitySearch } from '../components/NfseMunicipalitySearch.js';
import { STATE_META, stateTextColor } from '../components/serviceState.js';
import { NO_DATA } from '../lib/labels.js';
import { nfseIncidentHref } from '../lib/incidentRecord.js';
import { HOME, pageHref, reportPage } from '../lib/pages.js';
import { latestNfseReport, monthName } from '../lib/reports.js';
import { NFSE_FEED_PATH } from '../lib/feed.js';
import {
  formatAge,
  formatDateTime,
  formatDuration,
  formatTime,
  formatTimeFrom,
} from '../lib/time.js';
import {
  NFSE_LABEL,
  NFSE_STATE,
  formatNfseUptime,
  isNfseStale,
  nfseGroups,
  nfseHeadline,
  nfseLabel,
  nfseStrip,
  shortName,
} from '../lib/nfse.js';

const dim = { color: 'var(--text-dim)' };
const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const DOCS_URL =
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao';

/** As 24 h de uma API: uma faixa por 15 minutos, na cor do pior estado dela. */
function Strip({ file, service }: { file: NfseFileDTO; service: NfseServiceDTO }) {
  const cells = nfseStrip(file, service);
  const empty = cells.filter((c) => c.state === null).length;
  const first = cells[0]?.start;
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="color-mark flex h-8 items-stretch gap-px"
        role="img"
        aria-label={`Últimas 24 horas de ${shortName(service)} em faixas de ${file.stepMinutes} minutos${empty ? `, ${empty} sem medida` : ''}`}
      >
        {cells.map((c) => (
          <span
            key={c.start}
            data-state={c.state ?? 'EMPTY'}
            className="min-w-0 flex-1 rounded-[2px]"
            style={{ background: c.state ? STATE_META[c.state].color : 'var(--border)' }}
            title={`${formatTime(c.start)}: ${c.state ? STATE_META[c.state].label : 'sem medida'}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs" style={dim}>
        <span>{first !== undefined ? formatTime(first) : ''}</span>
        <span>{formatTime(Date.parse(file.measuredAt))}</span>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs" style={dim}>
        {label}
      </dt>
      <dd className="font-mono text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ServiceCard({
  file,
  service,
  now,
  stale,
}: {
  file: NfseFileDTO;
  service: NfseServiceDTO;
  now: number;
  stale: boolean;
}) {
  const since = service.since ? Date.parse(service.since) : NaN;
  // Depois da última medição ninguém sabe: a contagem para nela.
  const measured = Date.parse(file.measuredAt);
  return (
    <article
      className="flex flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={card}
      aria-labelledby={`nfse-${service.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={`nfse-${service.id}`} className="text-lg font-semibold">
            {service.name}
          </h3>
          <p className="text-sm leading-relaxed" style={dim}>
            {service.role}
          </p>
        </div>
        {service.unread ? (
          <StatusBadge state="ERROR" label={nfseLabel(service)} />
        ) : (
          <StatusBadge state={NFSE_STATE[service.status]} />
        )}
      </div>
      {service.detail && (
        <p className="text-sm">
          {nfseLabel(service)}: {service.detail}.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Fact
          label="Resposta"
          value={service.responseMs !== null ? `${service.responseMs} ms` : NO_DATA}
        />
        <Fact
          label="Conexão e TLS"
          value={service.handshakeMs !== null ? `${service.handshakeMs} ms` : NO_DATA}
        />
        <Fact label="No ar em 24 h" value={formatNfseUptime(service.uptime24h) ?? NO_DATA} />
        <Fact label="No ar em 7 dias" value={formatNfseUptime(service.uptime7d) ?? NO_DATA} />
      </dl>
      <Strip file={file} service={service} />
      <p className="flex flex-wrap items-center justify-between gap-2 text-xs" style={dim}>
        <span>
          {service.unread
            ? Number.isFinite(since)
              ? `Última leitura: ${NFSE_LABEL[service.status].toLowerCase()} desde ${formatTimeFrom(since, now)}`
              : 'Ainda sem nenhuma leitura'
            : Number.isFinite(since)
              ? `${service.status === 'offline' ? 'Fora' : 'No ar'} desde ${formatTimeFrom(since, now)} ${stale ? `até a última medição (${formatDuration(measured - since)})` : `(há ${formatDuration(measured - since)})`}`
              : 'Primeira medição'}
          {service.httpStatus !== null ? ` · HTTP ${service.httpStatus}` : ''}
        </span>
        <a
          href={service.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold hover:underline"
          style={{ color: 'var(--link)' }}
        >
          Página medida
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </p>
    </article>
  );
}

/** Uma queda da Sefin ou do ADN: de quando a quando, e quanto durou. */
function IncidentRow({
  incident,
  now,
  measured,
}: {
  incident: NfseIncidentDTO;
  now: number;
  /** A última medição: até onde se sabe que a queda durou. */
  measured: number;
}) {
  const start = Date.parse(incident.start);
  const end = incident.end === null ? null : Date.parse(incident.end);
  const name = incident.name.replace(/\s*\(.*\)$/, '');
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
      <span>
        <strong className="font-semibold">{name}</strong>{' '}
        {end === null
          ? `fora do ar desde ${formatTimeFrom(start, now)}, ainda sem voltar`
          : `fora do ar de ${formatTimeFrom(start, now)} às ${formatTimeFrom(end, start)}`}
      </span>
      <span className="flex flex-wrap items-baseline gap-x-3">
        <a
          href={nfseIncidentHref(incident)}
          className="py-1 text-xs font-semibold hover:underline"
          style={{ color: 'var(--link)' }}
        >
          Ver registro{' '}
          <span className="sr-only">
            de {name}, {formatDateTime(start)}
          </span>
        </a>
        <span
          className="font-mono text-xs tabular-nums"
          style={{ color: end === null ? 'var(--down)' : 'var(--text-dim)' }}
        >
          {formatDuration((end ?? measured) - start)}
        </span>
      </span>
    </li>
  );
}

/** As quedas da produção nos últimos 7 dias, com o RSS delas. */
function Incidents({ file, now }: { file: NfseFileDTO; now: number }) {
  const incidents = file.incidents ?? [];
  return (
    <section
      aria-labelledby="nfse-quedas"
      className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <h2 id="nfse-quedas" className="scroll-mt-32 text-xl font-semibold">
        Quedas nos últimos 7 dias
      </h2>
      {incidents.length ? (
        <ol className="divide-y" style={{ borderColor: 'var(--border)' }}>
          {incidents.map((x) => (
            <IncidentRow
              key={`${x.id}:${x.start}`}
              incident={x}
              now={now}
              measured={Date.parse(file.measuredAt)}
            />
          ))}
        </ol>
      ) : (
        <p className="text-sm" style={dim}>
          Nenhuma queda da Sefin Nacional ou do ADN nos últimos 7 dias.
        </p>
      )}
      <p className="text-sm leading-relaxed" style={dim}>
        Conta como queda quando a API fica fora em duas medições seguidas, uns 10 minutos: uma
        medição sozinha costuma ser a rede de quem mede. Para saber quando cair ou voltar, assine o{' '}
        <a
          className="inline-flex items-center gap-1 font-semibold hover:underline"
          href={collectedFileHref(NFSE_FEED_PATH)}
          type="application/rss+xml"
          style={{ color: 'var(--link)' }}
        >
          <Rss className="h-3.5 w-3.5" aria-hidden />
          RSS das quedas da NFS-e
        </a>{' '}
        num leitor de RSS ou no Slack, ou ligue o aviso no navegador acima.
      </p>
    </section>
  );
}

/**
 * NFS-e Nacional: se a emissão (Sefin Nacional) e a consulta (ADN) do Sistema
 * Nacional da NFS-e respondem, medido pela coleta a cada rodada. Fica fora do
 * painel dos autorizadores porque a NFS-e não passa pela SEFAZ dos estados.
 */
export function NfsePage() {
  const { toggle } = useTheme();
  const nfse = useNfse();
  const file = nfse.data ?? null;
  const loading = nfse.isLoading;
  const clock = useNow();
  const now = file ? Math.max(clock, Date.parse(file.measuredAt)) : clock;
  const groups = file ? nfseGroups(file) : { production: [], restricted: [] };
  const headline = file ? nfseHeadline(file) : null;
  const stale = file ? isNfseStale(file, now) : false;
  const byId = new Map(groups.production.map((s) => [s.id, s] as const));
  const sefin = byId.get('sefin');
  const adn = byId.get('adn');
  const lastMonth = latestNfseReport(useMonthlyReports().data);

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} onToggleTheme={toggle} />

      <PageHero
        eyebrow="NFS-e Nacional"
        title="A NFS-e Nacional está no ar?"
        intro={
          <>
            Se a emissão (Sefin Nacional) e a consulta (ADN, o Ambiente de Dados Nacional) da NFS-e
            estão respondendo, com o tempo de resposta e as últimas 24 horas. A NFS-e não passa pela
            SEFAZ dos estados, por isso fica numa página própria. Veja também se{' '}
            <a
              className="underline decoration-1 underline-offset-2"
              href="#municipios"
              style={{ color: 'var(--hero-text)' }}
            >
              o seu município já aderiu e já opera
            </a>
            .
          </>
        }
      >
        <KpiStrip>
          {[sefin, adn].map((s, i) => (
            <Kpi
              key={i}
              label={i === 0 ? 'Emissão (Sefin)' : 'Consulta (ADN)'}
              small
              text
              loading={loading}
              tone={
                s && !s.unread
                  ? s.status === 'online'
                    ? 'ok'
                    : s.status === 'slow'
                      ? 'warn'
                      : 'bad'
                  : undefined
              }
              context={
                s && (
                  <span>
                    {s.unread
                      ? 'falha na rede da coleta'
                      : s.responseMs !== null
                        ? `resposta em ${s.responseMs} ms`
                        : s.detail}
                  </span>
                )
              }
            >
              {s ? nfseLabel(s) : NO_DATA}
            </Kpi>
          ))}
          {[sefin, adn].map((s, i) => (
            <Kpi
              key={`u${i}`}
              label={i === 0 ? 'Sefin no ar em 7 dias' : 'ADN no ar em 7 dias'}
              loading={loading}
              context={<span>24 h: {formatNfseUptime(s?.uptime24h ?? null) ?? NO_DATA}</span>}
            >
              {formatNfseUptime(s?.uptime7d ?? null) ?? NO_DATA}
            </Kpi>
          ))}
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6"
      >
        {loading && <SkeletonLines lines={4} label="Carregando a NFS-e Nacional…" />}
        <LoadNotice query={nfse} what="a medição da NFS-e Nacional" />
        {!loading && !file && !nfse.isError && (
          <section className="rounded-2xl border p-5 sm:p-6" style={card}>
            <p className="text-sm" style={dim}>
              {missingFileText(
                'A medição da NFS-e Nacional não está disponível',
                'Ainda não há medição da NFS-e Nacional. Ela aparece depois da próxima coleta.'
              )}
            </p>
          </section>
        )}
        {file && headline && (
          <p className="text-base font-semibold" role="status">
            {headline.text}{' '}
            <span className="font-normal" style={dim}>
              Medido às {formatTime(Date.parse(file.measuredAt))} (horário de Brasília).
            </span>
          </p>
        )}
        {file && stale && (
          <p className="text-sm" style={{ color: stateTextColor('var(--slow)') }}>
            Sem medição nova há {formatAge(now - Date.parse(file.measuredAt))}: a página pode estar
            desatualizada.
          </p>
        )}
        {file && groups.production.length > 0 && (
          <section aria-labelledby="nfse-producao" className="flex flex-col gap-4">
            <h2 id="nfse-producao" className="text-xl font-semibold">
              Produção
            </h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {groups.production.map((s) => (
                <ServiceCard key={s.id} file={file} service={s} now={now} stale={stale} />
              ))}
            </div>
          </section>
        )}
        <NfseMunicipalitySearch />
        {file && (
          <div id="avisos" className="scroll-mt-20">
            <PushToggle
              topic="NFSE"
              of="da NFS-e Nacional"
              when="a NFS-e Nacional cair ou voltar"
            />
          </div>
        )}
        {file && <Incidents file={file} now={now} />}
        {lastMonth && (
          <NfseMonth
            report={lastMonth}
            id="nfse-mes"
            title={`No mês: ${monthName(lastMonth.month)}`}
          >
            <a
              href={pageHref(reportPage(lastMonth.month))}
              className="self-start font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
            >
              Relatório completo de {monthName(lastMonth.month)}
            </a>
          </NfseMonth>
        )}
        {file && groups.restricted.length > 0 && (
          <section aria-labelledby="nfse-restrita" className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 id="nfse-restrita" className="text-xl font-semibold">
                Produção restrita (testes)
              </h2>
              <p className="text-sm" style={dim}>
                O ambiente onde sistemas emissores testam a integração. Não vale para notas reais.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {groups.restricted.map((s) => (
                <ServiceCard key={s.id} file={file} service={s} now={now} stale={stale} />
              ))}
            </div>
          </section>
        )}

        <section
          id="como-medimos"
          className="flex gap-3 rounded-2xl border p-5 sm:p-6"
          style={card}
        >
          <Info className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--link)' }} aria-hidden />
          <div className="flex min-w-0 flex-col gap-2 text-sm leading-relaxed">
            <h2 className="text-xl font-semibold">Como medimos</h2>
            <p style={dim}>
              A cada coleta, um servidor do GitHub Actions (fora do Brasil) abre a página pública de
              documentação de cada API, no mesmo servidor que recebe as notas, e mede a conexão, o
              TLS e a resposta. Resposta abaixo de HTTP 500 conta como no ar; acima de 5 segundos,
              como lenta; erro 5xx, recusa ou 15 segundos sem resposta, como fora do ar. O ADN pede
              certificado digital já na conexão: quando ele recusa a conexão sem certificado, o
              servidor está respondendo e conta como no ar. Quando a coleta não consegue nem abrir a
              conexão, uma sonda da Globalping no Brasil confere: se ela alcança o servidor, a falha
              é da nossa rede, e a API fica sem leitura naquela medição, sem contar como queda.
              Nenhuma nota é emitida: as chamadas da API exigem certificado digital, então uma falha
              só na emissão com certificado não aparece aqui.
            </p>
            <p style={dim}>
              Os sistemas próprios das prefeituras não são medidos aqui, mesmo os que enviam as
              notas ao ambiente nacional.
            </p>
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-wrap items-center gap-1 self-start font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
            >
              Endereços oficiais das APIs (gov.br/nfse)
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
