import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarClock, ChevronRight, FileText } from 'lucide-react';
import type { NoteImpact, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { isUp } from '@monitor-sefaz/contracts/lite';
import {
  POLL_INTERVAL_MS,
  useIncidentArchive,
  useNews,
  useStatusSnapshot,
} from '../hooks/useStatus.js';
import { useNow } from '../hooks/useNow.js';
import { useTheme } from '../hooks/useTheme.js';
import { AlertPicker } from '../components/AlertPicker.js';
import { Footer } from '../components/Footer.js';
import { Header } from '../components/Header.js';
import { IncidentList } from '../components/IncidentList.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { NewsList } from '../components/NewsList.js';
import { PageHero } from '../components/PageHero.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { missingFileText } from '../lib/selfHost.js';
import { UpdateInfo } from '../components/UpdateInfo.js';
import { MaintenanceBanners } from '../components/MaintenanceNotice.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { stateTextColor } from '../components/serviceState.js';
import { isFailing } from '../lib/summary.js';
import { bpeObligations, bpeSchedule, isBpe, type BpeNote, type RolloutPhase } from '../lib/bpe.js';
import { archiveWithLiveStatus, filterIncidents } from '../lib/incidentArchive.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import { AUTHORIZER_NAME, authorizerLabel, NO_DATA } from '../lib/labels.js';
import { formatNewsDate, safeNewsLink } from '../lib/news.js';
import { AGENDA, HOME, pageHref } from '../lib/pages.js';
import { SOURCE_LABEL } from '../lib/sources.js';
import { dayKey, formatDate, formatTime, isStale } from '../lib/time.js';

const dim = { color: 'var(--text-dim)' };
const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const DAYS = 90;
const DAY_MS = 86_400_000;

/** Os serviços do BP-e juntos por autorizador: o SVRS atende 22 UFs com um servidor só. */
function byAuthorizer(services: readonly ServiceStatusDTO[]): [string, ServiceStatusDTO[]][] {
  const groups = new Map<string, ServiceStatusDTO[]>();
  for (const s of services) groups.set(s.authorizer, [...(groups.get(s.authorizer) ?? []), s]);
  return [...groups].sort(([, a], [, b]) => b.length - a.length);
}

function AuthorizerCard({ code, services }: { code: string; services: ServiceStatusDTO[] }) {
  const s =
    services.find((x) => isFailing(x.state)) ??
    services.find((x) => !isUp(x.state)) ??
    services[0]!;
  return (
    <li className="flex flex-col gap-3 rounded-2xl border p-5" style={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{authorizerLabel(code)}</h3>
        <StatusBadge state={s.state} />
      </div>
      <p className="text-sm" style={dim}>
        {services.length > 1
          ? `${AUTHORIZER_NAME[code] ?? code}, autoriza ${services.length} estados`
          : 'Autorizador próprio'}
      </p>
      <div
        className="mt-auto flex flex-col gap-1 border-t pt-3 text-[13px] leading-snug"
        style={dim}
      >
        <p>Fonte: {SOURCE_LABEL[s.source ?? 'integranotas']}</p>
        <p className="flex flex-wrap gap-x-4">
          {s.sourceCheckedAt && <span>Lida às {s.sourceCheckedAt.slice(0, 5)}</span>}
          {s.cStat !== null && <span>cStat {s.cStat}</span>}
        </p>
      </div>
    </li>
  );
}

const PHASE: Record<RolloutPhase, { label: string; color: string }> = {
  upcoming: { label: 'Vai entrar', color: 'var(--link)' },
  undated: { label: 'Sem data marcada', color: 'var(--slow)' },
  live: { label: 'Data já passou', color: 'var(--ok)' },
};

const IMPACT: Record<NoteImpact, string> = {
  event: 'Evento',
  layout: 'Campos do XML',
  validation: 'Validação',
  tax: 'Imposto ou valor',
};

/**
 * As colunas do cronograma no computador. No celular e no tablet, cada Nota
 * Técnica vira um bloco, com o rótulo em cima de cada data.
 */
const COLUMNS =
  'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_minmax(0,9.5rem)]';

function NoteDate({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[13px] lg:sr-only" style={dim}>
        {label}
      </dt>
      <dd
        className={`text-[15px] leading-snug tabular-nums [overflow-wrap:anywhere] ${strong ? 'font-bold' : ''}`}
      >
        {value}
      </dd>
    </div>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group min-w-0">
      <summary
        className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1 text-sm font-semibold [&::-webkit-details-marker]:hidden"
        style={{ color: 'var(--link)' }}
      >
        <ChevronRight
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        {title}
      </summary>
      {children}
    </details>
  );
}

/** Uma Nota Técnica: uma linha da tabela no computador, um bloco no celular. */
function NoteRow({ note }: { note: BpeNote }) {
  const phase = PHASE[note.phase];
  const href = safeNewsLink(note.item.link);
  const content = note.item.note;
  return (
    <li className="flex flex-col gap-3 border-t p-4 first:border-t-0 sm:p-5 lg:px-6">
      <div className={`grid gap-x-6 gap-y-4 lg:items-start ${COLUMNS}`}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 lg:flex-col lg:items-start lg:justify-start">
          <h3 className="text-base font-semibold leading-snug">
            NT {note.number} <span style={dim}>v{note.version}</span>
          </h3>
          <span
            className="whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold lg:hidden"
            style={{
              background: `color-mix(in srgb, ${phase.color} 14%, transparent)`,
              color: stateTextColor(phase.color),
            }}
          >
            {phase.label}
          </span>
          <p className="w-full text-[13px]" style={dim}>
            {note.item.publishedAt ? `Publicada em ${formatNewsDate(note.item.publishedAt)}` : ''}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 lg:contents">
          <NoteDate label="Produção" value={note.current.production ?? NO_DATA} strong />
          <NoteDate label="Homologação" value={note.current.homologation ?? NO_DATA} />
        </dl>
        <ul className="flex flex-wrap content-start gap-2" aria-label="Em que esta NT mexe">
          {(content?.impact ?? []).map((i) => (
            <li
              key={i}
              className="whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold"
              style={{ background: 'var(--surface-2)' }}
            >
              {IMPACT[i]}
            </li>
          ))}
        </ul>
        <span
          aria-hidden="true"
          className="hidden whitespace-nowrap rounded-full px-2.5 py-1 text-center text-xs font-semibold lg:block"
          style={{
            background: `color-mix(in srgb, ${phase.color} 14%, transparent)`,
            color: stateTextColor(phase.color),
          }}
        >
          {phase.label}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-x-10 gap-y-1 lg:grid-cols-2">
        {content && content.changes.length > 0 && (
          <Detail title={`O que muda (${content.changes.length})`}>
            <ul className="mb-2 mt-1 flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed">
              {content.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </Detail>
        )}
        {note.others.length > 0 && (
          <Detail title={`Outras datas desta NT (${note.others.length})`}>
            <ul className="mb-2 mt-1 flex flex-col gap-3 text-sm leading-relaxed">
              {note.others.map((row, i) => (
                <li key={i} className="flex flex-col gap-1">
                  <span className="font-semibold">
                    v{row.version}
                    {row.scope ? `: ${row.scope}` : ''}
                  </span>
                  <span className="flex flex-wrap gap-x-5" style={dim}>
                    <span>Homologação: {row.homologation ?? NO_DATA}</span>
                    <span>Produção: {row.production ?? NO_DATA}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Detail>
        )}
      </div>

      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-9 items-center gap-1.5 self-start text-sm font-semibold hover:underline"
          style={{ color: 'var(--link)' }}
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          Abrir a NT
          <span className="sr-only"> {note.number}</span>
        </a>
      )}
    </li>
  );
}

/**
 * Tudo do BP-e num lugar só: se está no ar em cada autorizador, quando cada Nota
 * Técnica entra em produção, as publicações (com a reforma tributária à parte),
 * o histórico de falhas e os alertas por assunto.
 */
export function BpePage() {
  const { toggle } = useTheme();
  const status = useStatusSnapshot(POLL_INTERVAL_MS);
  const news = useNews();
  const archive = useIncidentArchive();
  const [onlyReform, setOnlyReform] = useState(false);
  // Só depois de montar: no HTML pronto, o "hoje" envelheceria.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(dayKey(Date.now())), []);

  const services = useMemo(
    () => (status.data?.services ?? []).filter((s) => s.document === 'BPe'),
    [status.data]
  );
  const items = useMemo(() => (news.data?.items ?? []).filter(isBpe), [news.data]);
  const obligations = useMemo(() => bpeObligations(items), [items]);
  const reform = useMemo(() => items.filter((i) => i.taxReform), [items]);
  const schedule = useMemo(() => (today ? bpeSchedule(items, today) : []), [items, today]);
  const clock = useNow();
  const stale = !!status.data && isStale(Date.parse(status.data.generatedAt), clock);
  const archived = useMemo(
    () => archiveWithLiveStatus(archive.data, status.data),
    [archive.data, status.data]
  );
  const now = archived ? Math.max(Date.parse(archived.updatedAt), 0) || Date.now() : 0;
  const incidents = useMemo(
    () =>
      archived
        ? filterIncidents(incidentsFromArchive(archived), {
            document: 'BPe',
            since: now - DAYS * DAY_MS,
          })
        : [],
    [archived, now]
  );

  // O arquivo de falhas pode ser mais novo que os 90 dias: aí o período é o dele.
  const since = archived ? Date.parse(archived.since) : 0;
  const period = since > now - DAYS * DAY_MS ? `desde ${formatDate(since)}` : `em ${DAYS} dias`;
  const up = services.filter((s) => isUp(s.state)).length;
  const down = services.filter((s) => isFailing(s.state));
  const unread = services.filter((s) => s.state === 'ERROR');
  const allUnread = unread.length === services.length;
  const next = schedule.find((n) => n.phase === 'upcoming');
  const loadingNews = news.isLoading || today === null;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} onToggleTheme={toggle} />

      <PageHero
        eyebrow="BP-e"
        title="Como está o BP-e na SEFAZ?"
        width="max-w-7xl"
        intro="O Bilhete de Passagem Eletrônico em cada estado, quando cada Nota Técnica entra em produção, o que muda com a reforma tributária e o histórico de falhas."
      >
        <KpiStrip>
          <Kpi
            label="Estados no ar"
            loading={status.isLoading}
            tone={up > 0 && up === services.length ? 'ok' : undefined}
            context={
              status.data && <span>lido às {formatTime(Date.parse(status.data.generatedAt))}</span>
            }
          >
            {allUnread ? NO_DATA : `${up} de ${services.length}`}
          </Kpi>
          <Kpi
            label={stale ? 'Com problema na última leitura' : 'Com problema agora'}
            small
            text
            loading={status.isLoading}
            tone={down.length ? 'bad' : up > 0 && !unread.length ? 'ok' : undefined}
            context={
              unread.length > 0 && <span>Sem leitura: {unread.map((s) => s.uf).join(', ')}</span>
            }
          >
            {allUnread
              ? NO_DATA
              : down.length > 6
                ? `${down.length} estados`
                : down.map((s) => s.uf).join(', ') || 'Nenhum'}
          </Kpi>
          <Kpi
            label="Próxima entrada em produção"
            loading={loadingNews}
            context={next && <span>NT {next.number}</span>}
          >
            {next?.current.production ?? NO_DATA}
          </Kpi>
          <Kpi
            label={`Falhas ${period}`}
            loading={archive.isLoading}
            context={<span>quedas e lentidão</span>}
          >
            {archived ? incidents.length : NO_DATA}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-8 px-4 py-6"
      >
        <MaintenanceBanners documents={['BPe']} />
        <section aria-labelledby="bpe-status" className="flex flex-col gap-4">
          <h2 id="bpe-status" className="text-xl font-semibold">
            Quem autoriza, e como {stale ? 'estava na última leitura' : 'está agora'}
          </h2>
          {status.data && <UpdateInfo generatedAt={status.data.generatedAt} />}
          {status.isLoading && <SkeletonLines lines={3} label="Carregando o status do BP-e…" />}
          <LoadNotice query={status} what="o status do BP-e" />
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {byAuthorizer(services).map(([code, list]) => (
              <AuthorizerCard key={code} code={code} services={list} />
            ))}
          </ul>
        </section>

        <section aria-labelledby="bpe-producao" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="bpe-producao" className="flex items-center gap-2 text-xl font-semibold">
              <CalendarClock
                className="h-5 w-5"
                style={{ color: 'var(--link)' }}
                aria-hidden="true"
              />
              Entrada em produção
            </h2>
            <p className="text-sm" style={dim}>
              A versão mais nova de cada Nota Técnica do BP-e, com as datas previstas na própria NT.
              O portal pode adiar por aviso: confira nas notícias abaixo. As datas dos outros
              documentos estão na{' '}
              <a
                href={pageHref(AGENDA)}
                className="font-semibold underline"
                style={{ color: 'var(--link)' }}
              >
                agenda
              </a>
              .
            </p>
          </div>
          {obligations.length > 0 && (
            <div className="rounded-2xl border" style={card}>
              <h3 className="px-4 pb-3 pt-4 text-base font-semibold sm:px-5 lg:px-6">
                Emissão obrigatória
              </h3>
              <ul className="flex flex-col">
                {obligations.map((o) => (
                  <li
                    key={o.what}
                    className="grid grid-cols-1 gap-x-6 gap-y-1 border-t px-4 py-3 text-sm leading-relaxed sm:grid-cols-[7rem_minmax(0,1fr)] sm:px-5 lg:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] lg:px-6"
                  >
                    <span className="text-[15px] font-bold tabular-nums">
                      {formatNewsDate(o.date)}
                    </span>
                    <span>BP-e {o.what}</span>
                    <a
                      href={safeNewsLink(o.item.link) ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold hover:underline sm:col-start-2 lg:col-start-3"
                      style={{ color: 'var(--link)' }}
                    >
                      {o.item.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {loadingNews ? (
            <SkeletonLines lines={3} label="Carregando as datas…" />
          ) : news.isError && !news.data ? (
            <LoadNotice query={news} what="as datas das Notas Técnicas" />
          ) : schedule.length > 0 ? (
            <div className="rounded-2xl border" style={card}>
              <div
                aria-hidden="true"
                className={`hidden gap-x-6 border-b px-6 py-3 text-[13px] font-semibold lg:grid ${COLUMNS}`}
                style={dim}
              >
                <span>Nota Técnica</span>
                <span>Produção</span>
                <span>Homologação</span>
                <span>Em que mexe</span>
                <span className="text-center">Situação</span>
              </div>
              <ul className="flex flex-col">
                {schedule.map((note) => (
                  <NoteRow key={note.number} note={note} />
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm" style={dim}>
              {missingFileText(
                'As datas das Notas Técnicas não estão disponíveis',
                'As datas aparecem aqui depois da próxima coleta de notícias.'
              )}
            </p>
          )}
        </section>

        <section
          id="alertas"
          aria-labelledby="bpe-alertas"
          className="flex scroll-mt-20 flex-col gap-4 rounded-2xl border p-5 sm:p-6"
          style={{
            ...card,
            borderColor: 'color-mix(in srgb, var(--accent) 25%, var(--border))',
          }}
        >
          <div className="flex flex-col gap-1">
            <h2 id="bpe-alertas" className="text-xl font-semibold">
              Receba no Slack só o que interessa
            </h2>
            <p className="text-sm" style={dim}>
              Marque os assuntos e copie o comando para o canal do seu time.
            </p>
          </div>
          <AlertPicker theme="bpe" preselect />
        </section>

        <section aria-labelledby="bpe-noticias" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="bpe-noticias" className="text-xl font-semibold">
              Notícias do BP-e
            </h2>
            <div
              role="group"
              aria-label="Assunto das notícias"
              className="inline-flex flex-wrap gap-1 rounded-xl p-1"
              style={{ background: 'var(--surface-2)' }}
            >
              {(
                [
                  [false, 'Tudo', items.length],
                  [true, 'Reforma tributária', reform.length],
                ] as const
              ).map(([value, label, n]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={onlyReform === value}
                  onClick={() => setOnlyReform(value)}
                  className="min-h-9 rounded-lg px-3.5 text-sm font-semibold"
                  style={
                    onlyReform === value
                      ? { background: 'var(--surface)', boxShadow: 'var(--shadow)' }
                      : { color: 'var(--text-dim)' }
                  }
                >
                  {label}{' '}
                  <span className="font-mono text-[11px]" aria-hidden="true">
                    {n}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <LoadNotice query={news} what="as publicações" />
          {news.isLoading ? (
            <SkeletonLines lines={4} label="Carregando as publicações…" />
          ) : !news.data ? null : items.length > 0 ? (
            <NewsList
              key={String(onlyReform)}
              items={onlyReform ? reform : items}
              pageSize={10}
              singleDocument
            />
          ) : (
            <p className="text-sm" style={dim}>
              Nenhuma publicação do BP-e no feed.
            </p>
          )}
        </section>

        <section aria-labelledby="bpe-falhas" className="flex flex-col gap-4">
          <h2 id="bpe-falhas" className="text-xl font-semibold">
            Falhas {period}
          </h2>
          <LoadNotice query={archive} what="o histórico de falhas" />
          {archive.isLoading ? (
            <SkeletonLines lines={3} label="Carregando as falhas…" />
          ) : !archive.data ? null : !archived ? (
            <p className="text-sm" style={dim}>
              {missingFileText(
                'As ocorrências não estão disponíveis',
                'O arquivo de ocorrências começa a ser gravado na próxima coleta.'
              )}
            </p>
          ) : (
            <IncidentList
              incidents={incidents}
              now={now}
              stale={isStale(now, clock)}
              showService
              recordLinks
              limit={10}
              emptyText={`Nenhuma queda ou lentidão do BP-e ${period}.`}
            />
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
