import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarPlus, FileText, Rss, TriangleAlert } from 'lucide-react';
import type { DocumentType, NewsItemDTO } from '@monitor-sefaz/contracts';
import { useNews } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { useUrlFilter } from '../hooks/useUrlFilter.js';
import { Footer } from '../components/Footer.js';
import { Header } from '../components/Header.js';
import { Kpi, KpiStrip } from '../components/Kpi.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { PageHero } from '../components/PageHero.js';
import { SkeletonLines } from '../components/Skeleton.js';
import {
  AGENDA_DOCUMENTS,
  agendaDateLabel,
  buildAgenda,
  daysUntilLabel,
  olderDateText,
  type AgendaEntry,
  type AgendaNote,
  type UnreadReason,
} from '../lib/agenda.js';
import { AGENDA_CALENDAR_PATH, TOPIC_FEEDS } from '../lib/feedPaths.js';
import { NO_DATA } from '../lib/labels.js';
import { formatNewsDate, safeNewsLink } from '../lib/news.js';
import { BPE, HOME, pageHref } from '../lib/pages.js';
import { collectedFileHref, missingFileText } from '../lib/selfHost.js';
import { dayKey } from '../lib/time.js';

const DOCUMENT_VALUES = AGENDA_DOCUMENTS.map((d) => d.value);

const dim = { color: 'var(--text-dim)' };
const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const linkColor = { color: 'var(--link)' };

/** O aviso do portal que muda as datas de uma NT, com o link dele. */
function NoticeWarning({ notice }: { notice: NewsItemDTO }) {
  const href = safeNewsLink(notice.link);
  return (
    <p
      className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm leading-snug"
      style={{ background: 'color-mix(in srgb, var(--slow) 14%, var(--surface))' }}
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        Há um aviso posterior do portal sobre as datas desta NT
        {notice.publishedAt ? `, de ${formatNewsDate(notice.publishedAt)}` : ''}. Confira:{' '}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline [overflow-wrap:anywhere]"
          >
            {notice.title}
          </a>
        ) : (
          notice.title
        )}
      </span>
    </p>
  );
}

/** O link da NT, quando ela saiu e quando a tabela de datas foi lida. */
function NoteSource({ note: { item, name } }: { note: AgendaNote }) {
  const href = safeNewsLink(item.link);
  const when = [
    item.publishedAt && `Publicada em ${formatNewsDate(item.publishedAt)}`,
    item.rolloutReadAt && `datas lidas em ${formatNewsDate(item.rolloutReadAt)}`,
  ].filter(Boolean);
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" style={dim}>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-8 items-center gap-1.5 text-sm font-semibold hover:underline"
          style={linkColor}
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          Abrir a NT<span className="sr-only">: {name}</span>
        </a>
      )}
      <span>{when.join(', ')}</span>
    </p>
  );
}

function EntryItem({ entry, today }: { entry: AgendaEntry; today: string }) {
  const { note, parts, older } = entry;
  const until = daysUntilLabel(entry.date, today);
  return (
    <li className="flex flex-col gap-2 border-t p-4 first:border-t-0 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-lg font-bold tabular-nums first-letter:uppercase">
          {agendaDateLabel(entry)}
        </p>
        {until && (
          <p className="text-[13px]" style={dim}>
            {until}
          </p>
        )}
      </div>
      <h3 className="text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
        {note.name}{' '}
        {note.version && (
          <span className="font-normal" style={dim}>
            v{note.version}
          </span>
        )}
      </h3>
      {parts.map(
        (part, i) =>
          part.scope && (
            <p key={i} className="text-sm leading-relaxed [overflow-wrap:anywhere]">
              {part.scope}
            </p>
          )
      )}
      {older && (
        <p className="text-[13px] leading-snug" style={dim}>
          {olderDateText(entry)}
        </p>
      )}
      {note.notice && <NoticeWarning notice={note.notice} />}
      <NoteSource note={note} />
    </li>
  );
}

function DateColumn({
  id,
  title,
  hint,
  entries,
  today,
}: {
  id: string;
  title: string;
  hint: string;
  entries: readonly AgendaEntry[];
  today: string;
}) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-xl font-semibold">
          {title} <span style={dim}>({entries.length})</span>
        </h2>
        <p className="text-sm" style={dim}>
          {hint}
        </p>
      </div>
      {entries.length > 0 ? (
        <ol className="flex flex-col rounded-2xl border" style={card}>
          {entries.map((entry) => (
            <EntryItem key={`${entry.note.item.id}|${entry.date}`} entry={entry} today={today} />
          ))}
        </ol>
      ) : (
        <p className="rounded-2xl border p-4 text-sm sm:p-5" style={{ ...card, ...dim }}>
          Nenhuma data marcada daqui para a frente nas Notas Técnicas lidas.
        </p>
      )}
    </section>
  );
}

const UNREAD_TEXT: Record<UnreadReason, string> = {
  queued: 'O PDF ainda não foi lido: está na fila das próximas coletas.',
  failed: 'O PDF não abriu nas tentativas da coleta.',
  'no-table': 'O leitor não achou a tabela de datas neste PDF.',
  ambiguous: 'A tabela tem uma data que não dá para ler com certeza.',
};

/** Uma lista de Notas Técnicas que não têm data na agenda, com o porquê. */
function NoteList({
  id,
  title,
  hint,
  notes,
}: {
  id: string;
  title: string;
  hint: string;
  notes: readonly { note: AgendaNote; text?: string }[];
}) {
  if (notes.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-xl font-semibold">
          {title} <span style={dim}>({notes.length})</span>
        </h2>
        <p className="text-sm" style={dim}>
          {hint}
        </p>
      </div>
      <ul className="flex flex-col rounded-2xl border" style={card}>
        {notes.map(({ note, text }) => (
          <li
            key={note.item.id}
            className="flex flex-col gap-1.5 border-t p-4 first:border-t-0 sm:p-5"
          >
            <h3 className="text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
              {note.name}{' '}
              {note.version && note.name !== note.item.title && (
                <span className="font-normal" style={dim}>
                  v{note.version}
                </span>
              )}
            </h3>
            {text && <p className="text-sm leading-relaxed">{text}</p>}
            {note.notice && <NoticeWarning notice={note.notice} />}
            <NoteSource note={note} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function FilterButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className="min-h-9 rounded-lg px-3 text-sm font-semibold"
      style={
        pressed
          ? { background: 'var(--surface)', boxShadow: 'var(--shadow)' }
          : { color: 'var(--text-dim)' }
      }
    >
      {children}
    </button>
  );
}

/**
 * A agenda: as próximas datas de homologação e de produção de cada Nota Técnica, de todos
 * os documentos, com o que ainda não tem data e o que não deu para ler à parte.
 */
export function AgendaPage() {
  const { toggle } = useTheme();
  const news = useNews();
  const [document, setDocument] = useUrlFilter<DocumentType | 'ALL'>(
    'documento',
    'ALL',
    DOCUMENT_VALUES
  );
  // Só depois de montar: no HTML pronto, o "hoje" envelheceria.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(dayKey(Date.now())), []);

  const items = news.data?.items;
  const agenda = useMemo(
    () => (today ? buildAgenda(items ?? [], today, document) : null),
    [items, today, document]
  );
  const loading = news.isLoading || agenda === null;
  const next = (entries: readonly AgendaEntry[] | undefined) => entries?.[0];
  const nextProduction = next(agenda?.production);
  const nextHomologation = next(agenda?.homologation);
  const undatedTotal = agenda ? agenda.undated.length + agenda.unread.length : 0;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="agenda" onToggleTheme={toggle} />

      <PageHero
        eyebrow="Agenda"
        title="O que muda nos documentos fiscais, e quando"
        intro="As próximas datas de homologação e produção das Notas Técnicas de cada documento, lidas da tabela de datas do próprio PDF."
      >
        <KpiStrip>
          <Kpi
            label="Próxima produção"
            small
            loading={loading}
            context={nextProduction && <span>{nextProduction.note.name}</span>}
          >
            {nextProduction ? agendaDateLabel(nextProduction) : NO_DATA}
          </Kpi>
          <Kpi
            label="Próxima homologação"
            small
            loading={loading}
            context={nextHomologation && <span>{nextHomologation.note.name}</span>}
          >
            {nextHomologation ? agendaDateLabel(nextHomologation) : NO_DATA}
          </Kpi>
          <Kpi
            label="Sem data"
            small
            loading={loading}
            context={<span>sem data marcada ou sem leitura</span>}
          >
            {items ? undatedTotal : NO_DATA}
          </Kpi>
          <Kpi
            label="Última leitura de datas"
            small
            loading={loading}
            context={<span>de um PDF novo</span>}
          >
            {agenda?.readAt ? formatNewsDate(agenda.readAt) : NO_DATA}
          </Kpi>
        </KpiStrip>
      </PageHero>

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-7xl flex-col gap-8 px-4 py-6"
      >
        <div className="flex flex-col gap-3">
          <div
            role="group"
            aria-label="Documento"
            className="flex flex-wrap gap-1 self-start rounded-xl p-1"
            style={{ background: 'var(--surface-2)' }}
          >
            <FilterButton pressed={document === 'ALL'} onClick={() => setDocument('ALL')}>
              Todos
            </FilterButton>
            {AGENDA_DOCUMENTS.map(({ value, label }) => (
              <FilterButton
                key={value}
                pressed={document === value}
                onClick={() => setDocument(value)}
              >
                {label}
              </FilterButton>
            ))}
          </div>
          <p className="max-w-3xl text-sm leading-relaxed" style={dim}>
            São as datas previstas na própria Nota Técnica. O portal pode adiar por aviso, sem
            publicar a NT de novo: quando há um aviso posterior que cita a NT, ele aparece junto da
            data. Confirme sempre no link oficial.
          </p>
        </div>

        <LoadNotice query={news} what="as datas das Notas Técnicas" />
        {loading ? (
          <SkeletonLines lines={5} label="Carregando as datas…" />
        ) : !items ? null : items.length === 0 ? (
          <p className="text-sm" style={dim}>
            {missingFileText(
              'As datas das Notas Técnicas não estão disponíveis',
              'As datas aparecem aqui depois da próxima coleta de notícias.'
            )}
          </p>
        ) : (
          <>
            <NoteList
              id="agenda-avisos"
              title="Datas alteradas por aviso"
              hint="As datas da tabela destas NTs já passaram, mas um aviso posterior do portal trata delas."
              notes={agenda.noticed.map((note) => ({ note }))}
            />
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-start lg:gap-6">
              <DateColumn
                id="agenda-producao"
                title="Produção"
                hint="Quando passa a valer para as notas de verdade."
                entries={agenda.production}
                today={today!}
              />
              <DateColumn
                id="agenda-homologacao"
                title="Homologação"
                hint="Quando dá para testar no ambiente de homologação."
                entries={agenda.homologation}
                today={today!}
              />
            </div>

            {agenda.obligations.length > 0 && (
              <section aria-labelledby="agenda-obrigatoria" className="flex flex-col gap-3">
                <h2 id="agenda-obrigatoria" className="text-xl font-semibold">
                  Emissão obrigatória do BP-e
                </h2>
                <ul className="flex flex-col rounded-2xl border" style={card}>
                  {agenda.obligations.map((o) => (
                    <li
                      key={o.what}
                      className="flex flex-col gap-1 border-t p-4 text-sm leading-relaxed first:border-t-0 sm:p-5"
                    >
                      <span className="text-lg font-bold tabular-nums">
                        {formatNewsDate(o.date)}
                      </span>
                      <span>BP-e {o.what}</span>
                      <a
                        href={safeNewsLink(o.item.link) ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        className="self-start font-semibold hover:underline"
                        style={linkColor}
                      >
                        {o.item.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <NoteList
              id="agenda-sem-marcada"
              title="Sem data marcada"
              hint="A própria Nota Técnica diz que a implementação é futura."
              notes={agenda.undated.map((note) => ({ note }))}
            />
            <NoteList
              id="agenda-sem-leitura"
              title="Sem data lida"
              hint="O monitor não conseguiu a data destas NTs. Veja no PDF."
              notes={agenda.unread.map(({ note, reason }) => ({ note, text: UNREAD_TEXT[reason] }))}
            />
          </>
        )}

        <section
          aria-labelledby="agenda-receber"
          className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6"
          style={{
            ...card,
            borderColor: 'color-mix(in srgb, var(--accent) 25%, var(--border))',
          }}
        >
          <h2 id="agenda-receber" className="text-xl font-semibold">
            Receba a agenda
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed" style={dim}>
            Assine o calendário pelo endereço no Google Agenda, no Outlook ou no iPhone, e as datas
            novas entram sozinhas. O RSS avisa quando uma data é marcada ou muda e no dia em que ela
            chega. A data que só diz o mês fica fora do calendário.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={collectedFileHref(AGENDA_CALENDAR_PATH)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white"
              style={{ background: 'var(--accent)' }}
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Calendário (.ics)
            </a>
            <a
              href={collectedFileHref(TOPIC_FEEDS.agenda.path)}
              type="application/rss+xml"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <Rss className="h-4 w-4" aria-hidden="true" />
              RSS da agenda
            </a>
          </div>
          <p className="text-sm" style={dim}>
            Só do BP-e? A{' '}
            <a href={pageHref(BPE)} className="font-semibold underline" style={linkColor}>
              página do BP-e
            </a>{' '}
            traz também o que cada NT muda e o status em cada estado.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
