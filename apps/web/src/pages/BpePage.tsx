import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, FileText } from 'lucide-react';
import {
  isUp,
  type NoteImpact,
  type RolloutRowDTO,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { useIncidentArchive, useNews, useStatusSnapshot } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { AlertPicker } from '../components/AlertPicker.js';
import { Footer } from '../components/Footer.js';
import { Header } from '../components/Header.js';
import { IncidentList } from '../components/IncidentList.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { NewsList } from '../components/NewsList.js';
import { PageHero } from '../components/PageHero.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { StatusBadge } from '../components/StatusBadge.js';
import { stateTextColor } from '../components/serviceState.js';
import { bpeObligations, bpeSchedule, isBpe, type BpeNote, type RolloutPhase } from '../lib/bpe.js';
import { filterIncidents } from '../lib/incidentArchive.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import { AUTHORIZER_NAME, authorizerLabel, NO_DATA } from '../lib/labels.js';
import { formatNewsDate, safeNewsLink } from '../lib/news.js';
import { HOME, pageHref } from '../lib/pages.js';
import { SOURCE_LABEL } from '../lib/sources.js';
import { dayKey, formatDate, formatTime } from '../lib/time.js';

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
  const s = services.find((x) => !isUp(x.state)) ?? services[0]!;
  return (
    <li className="flex flex-col gap-2.5 rounded-2xl border p-4" style={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{authorizerLabel(code)}</h3>
        <StatusBadge state={s.state} />
      </div>
      <p className="text-sm" style={dim}>
        {services.length > 1
          ? `${AUTHORIZER_NAME[code] ?? code}, autoriza ${services.length} estados`
          : 'Autorizador próprio'}
      </p>
      <p className="text-xs" style={dim}>
        Fonte: {SOURCE_LABEL[s.source ?? 'integranotas']}
        {s.sourceCheckedAt ? `, lida às ${s.sourceCheckedAt.slice(0, 5)}` : ''}
        {s.cStat !== null ? ` · cStat ${s.cStat}` : ''}
      </p>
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

function RolloutRow({ row }: { row: RolloutRowDTO }) {
  return (
    <li className="flex flex-col gap-0.5 border-t py-2 text-xs first:border-t-0" style={dim}>
      <span className="font-semibold" style={{ color: 'var(--text)' }}>
        v{row.version}
        {row.scope ? `: ${row.scope}` : ''}
      </span>
      <span>
        Homologação: {row.homologation ?? NO_DATA} · Produção: {row.production ?? NO_DATA}
      </span>
    </li>
  );
}

function NoteCard({ note }: { note: BpeNote }) {
  const phase = PHASE[note.phase];
  const href = safeNewsLink(note.item.link);
  const content = note.item.note;
  return (
    <li className="flex flex-col gap-3 rounded-2xl border p-4 sm:p-5" style={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          NT {note.number} <span style={dim}>v{note.version}</span>
        </h3>
        <span
          className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
          style={{
            background: `color-mix(in srgb, ${phase.color} 14%, transparent)`,
            color: stateTextColor(phase.color),
          }}
        >
          {phase.label}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs" style={dim}>
            Produção
          </dt>
          <dd className="font-mono text-base font-bold">{note.current.production ?? NO_DATA}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs" style={dim}>
            Homologação
          </dt>
          <dd className="font-mono text-base">{note.current.homologation ?? NO_DATA}</dd>
        </div>
      </dl>
      {content && content.impact.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Em que esta NT mexe">
          {content.impact.map((i) => (
            <li
              key={i}
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ background: 'var(--surface-2)' }}
            >
              {IMPACT[i]}
            </li>
          ))}
        </ul>
      )}
      {content && content.changes.length > 0 && (
        <details className="text-sm">
          <summary
            className="cursor-pointer text-xs font-semibold"
            style={{ color: 'var(--link)' }}
          >
            O que muda ({content.changes.length})
          </summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-4 text-xs" style={dim}>
            {content.changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </details>
      )}
      {note.others.length > 0 && (
        <details className="text-sm">
          <summary
            className="cursor-pointer text-xs font-semibold"
            style={{ color: 'var(--link)' }}
          >
            Outras datas desta NT ({note.others.length})
          </summary>
          <ul className="mt-2 flex flex-col">
            {note.others.map((row, i) => (
              <RolloutRow key={i} row={row} />
            ))}
          </ul>
        </details>
      )}
      <p className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs" style={dim}>
        <span>
          {note.item.publishedAt ? `Publicada em ${formatNewsDate(note.item.publishedAt)}` : ''}
        </span>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center gap-1 font-semibold hover:underline"
            style={{ color: 'var(--link)' }}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Abrir a NT
          </a>
        )}
      </p>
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
  const status = useStatusSnapshot();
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
  const now = archive.data ? Math.max(Date.parse(archive.data.updatedAt), 0) || Date.now() : 0;
  const incidents = useMemo(
    () =>
      archive.data
        ? filterIncidents(incidentsFromArchive(archive.data), {
            document: 'BPe',
            since: now - DAYS * DAY_MS,
          })
        : [],
    [archive.data, now]
  );

  // O arquivo de falhas pode ser mais novo que os 90 dias: aí o período é o dele.
  const since = archive.data ? Date.parse(archive.data.since) : 0;
  const period = since > now - DAYS * DAY_MS ? `desde ${formatDate(since)}` : `em ${DAYS} dias`;
  const up = services.filter((s) => isUp(s.state)).length;
  const down = services.filter((s) => !isUp(s.state));
  const next = schedule.find((n) => n.phase === 'upcoming');
  const loadingNews = news.isLoading || today === null;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="bpe" onToggleTheme={toggle} />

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
            tone={services.length > 0 && down.length === 0 ? 'ok' : undefined}
            context={
              status.data && <span>lido às {formatTime(Date.parse(status.data.generatedAt))}</span>
            }
          >
            {services.length ? `${up} de ${services.length}` : NO_DATA}
          </Kpi>
          <Kpi
            label="Com problema agora"
            small
            text
            loading={status.isLoading}
            tone={services.length ? (down.length ? 'bad' : 'ok') : undefined}
          >
            {services.length ? down.map((s) => s.uf).join(', ') || 'Nenhum' : NO_DATA}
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
            {archive.data ? incidents.length : NO_DATA}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-6">
        <section aria-labelledby="bpe-status" className="flex flex-col gap-4">
          <h2 id="bpe-status" className="text-xl font-semibold">
            Quem autoriza, e como está agora
          </h2>
          {status.isLoading && <SkeletonLines lines={3} label="Carregando o status do BP-e…" />}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
              O portal pode adiar por aviso: confira nas notícias abaixo.
            </p>
          </div>
          {obligations.length > 0 && (
            <div className="rounded-2xl border p-4 sm:p-5" style={card}>
              <h3 className="font-semibold">Emissão obrigatória</h3>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {obligations.map((o) => (
                  <li key={o.what} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono font-bold">{formatNewsDate(o.date)}</span>
                    <span>BP-e {o.what}</span>
                    <a
                      href={safeNewsLink(o.item.link) ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold hover:underline"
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
          ) : schedule.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {schedule.map((note) => (
                <NoteCard key={note.number} note={note} />
              ))}
            </ul>
          ) : (
            <p className="text-sm" style={dim}>
              As datas aparecem aqui depois da próxima coleta de notícias.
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
              className="inline-flex gap-1 rounded-xl p-1"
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
          {news.isLoading ? (
            <SkeletonLines lines={4} label="Carregando as publicações…" />
          ) : items.length > 0 ? (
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
          {archive.isLoading ? (
            <SkeletonLines lines={3} label="Carregando as falhas…" />
          ) : (
            <IncidentList
              incidents={incidents}
              now={now}
              showService
              limit={10}
              emptyText={
                archive.data
                  ? `Nenhuma queda ou lentidão do BP-e ${period}.`
                  : 'O histórico de falhas não carregou. Recarregue a página para tentar de novo.'
              }
            />
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
