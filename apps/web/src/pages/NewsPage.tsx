import { useEffect, useMemo, useState } from 'react';
import type { MaintenanceNoticeDTO } from '@monitor-sefaz/contracts';
import { useMaintenance, useNews } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Footer } from '../components/Footer.js';
import { ClassTribCard } from '../components/ClassTribCard.js';
import { OutageText, PortalText, UndatedNotice } from '../components/MaintenanceNotice.js';
import { NewsList } from '../components/NewsList.js';
import { CopyLinkButton } from '../components/CopyLinkButton.js';
import { CalendarClock, CalendarPlus, Rss } from 'lucide-react';
import { AGENDA, HOME, pageHref } from '../lib/pages.js';
import { formatNewsDate } from '../lib/news.js';
import { feedPath } from '../lib/feed.js';
import {
  WINDOW_HOURS,
  announcedOutages,
  sundayWindow,
  type AnnouncedOutage,
} from '../lib/maintenance.js';
import { TIME_ZONE, formatTimeFrom } from '../lib/time.js';
import { NO_DATA } from '../lib/labels.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { collectedFileHref, missingFileText } from '../lib/selfHost.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { DocNames } from '../components/DocNames.js';
import { PushToggle } from '../components/PushToggle.js';

const dim = { color: 'var(--text-dim)' };
const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  timeZone: TIME_ZONE,
});

/**
 * A janela de domingo do SVRS, com o que o portal dele diz, e as paradas anunciadas. Só
 * depois de carregar: no HTML pronto, a data envelheceria.
 */
function NextMaintenance() {
  const maintenance = useMaintenance();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), [maintenance.dataUpdatedAt]);
  const file = maintenance.data;
  const ready = now !== null && !maintenance.isPending;
  const window = ready ? sundayWindow(file, now) : null;
  const [weekday, date] = window ? dateFmt.format(window.start).split(', ') : [];
  const clear = window?.status === 'clear';
  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6" style={card}>
      <h2 className="text-xl font-semibold">Manutenção do SVRS</h2>
      <div className="flex items-center gap-3">
        <span
          className="flex w-[60px] shrink-0 flex-col items-center rounded-[10px] py-1.5 font-mono text-[13px] font-bold"
          style={
            clear
              ? { background: 'var(--surface-2)', color: 'var(--text-dim)' }
              : {
                  background: 'color-mix(in srgb, var(--slow) 16%, var(--surface))',
                  color: 'color-mix(in oklab, var(--slow) 50%, var(--text))',
                }
          }
        >
          <span>{date ?? NO_DATA}</span>
          <span className="text-[11px] uppercase">{weekday?.replace('.', '') ?? ''}</span>
        </span>
        <p className="min-w-0 text-sm leading-snug [overflow-wrap:anywhere]">
          {clear ? (
            <>
              Sem manutenção prevista para {date}, segundo o portal do SVRS (lido às{' '}
              {formatTimeFrom(window.readAt!, now!)}). A janela semanal é aos domingos,{' '}
              {WINDOW_HOURS}.
            </>
          ) : (
            <>
              Toda semana, aos domingos, {WINDOW_HOURS} (Brasília). Os estados que usam o SVRS podem
              ficar fora do ar nesse intervalo.{' '}
              {window && <PortalText window={window} now={now!} />}
            </>
          )}
        </p>
      </div>
      {ready && (
        <MaintenanceList outages={announcedOutages(file, now)} notices={file?.notices ?? []} />
      )}
      <a
        href={`${import.meta.env.BASE_URL}data/manutencao-svrs.ics`}
        className="inline-flex min-h-8 items-center gap-1.5 self-start rounded-lg border px-3 py-1.5 text-xs font-semibold"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
        Pôr na sua agenda (.ics)
      </a>
    </section>
  );
}

/** As paradas com data e, depois, os avisos de que não deu para tirar a data. */
function MaintenanceList({
  outages,
  notices,
}: {
  outages: AnnouncedOutage[];
  notices: MaintenanceNoticeDTO[];
}) {
  if (outages.length + notices.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2 text-sm leading-snug">
      {outages.map((item) => (
        <li key={item.outage.id} className="[overflow-wrap:anywhere]">
          <OutageText {...item} />
        </li>
      ))}
      {notices.map((notice) => (
        <li
          key={`${notice.publishedAt} ${notice.title}`}
          className="[overflow-wrap:anywhere]"
          style={dim}
        >
          <UndatedNotice notice={notice} />
        </li>
      ))}
    </ul>
  );
}

/** O caminho para a agenda: as datas saem das mesmas Notas Técnicas desta lista. */
function AgendaCard() {
  return (
    <section
      aria-labelledby="agenda"
      className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <h2 id="agenda" className="text-xl font-semibold">
        Quando cada mudança entra
      </h2>
      <p className="text-sm leading-relaxed" style={dim}>
        As próximas datas de homologação e produção das Notas Técnicas, de todos os documentos.
      </p>
      <a
        href={pageHref(AGENDA)}
        className="inline-flex min-h-8 items-center gap-1.5 self-start rounded-lg border px-3 py-1.5 text-xs font-semibold"
        style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
        Ver a agenda
      </a>
    </section>
  );
}

/**
 * "Receba as ocorrências", como no protótipo: o RSS geral das quedas e
 * instabilidades e o caminho para o RSS e os alertas de cada estado. O e-mail
 * do protótipo fica para quando o site tiver como enviar.
 */
export function FeedCard() {
  const href = collectedFileHref(feedPath());
  return (
    <section
      aria-labelledby="receba"
      className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6"
      style={{
        ...card,
        background: 'color-mix(in srgb, var(--accent) 4%, var(--surface))',
        borderColor: 'color-mix(in srgb, var(--accent) 18%, var(--border))',
      }}
    >
      <h2 id="receba" className="text-xl font-semibold">
        Receba as ocorrências
      </h2>
      <p className="text-sm leading-relaxed" style={dim}>
        Quedas, instabilidades e normalizações dos últimos 7 dias, em qualquer leitor de RSS.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={href}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
          style={{ background: 'var(--accent)' }}
        >
          <Rss className="h-3.5 w-3.5" aria-hidden="true" />
          Assinar o RSS
        </a>
        <CopyLinkButton label="Copiar endereço do RSS" href={href} />
      </div>
      <p className="text-xs leading-relaxed" style={dim}>
        Cada estado tem o próprio RSS e alertas no navegador, na página dele.
      </p>
    </section>
  );
}

/**
 * Aba de notícias: o feed que o GitHub Actions monta de hora em hora com o que
 * sai nos portais da NF-e e do CT-e (Notas Técnicas, Informes Técnicos, Ajustes
 * SINIEF) e nas notícias da Receita Federal, da Fazenda e do Comitê Gestor do
 * IBS que tratam de documentos fiscais.
 * O site só lê o news.json publicado; não busca nada nas fontes.
 */
export function NewsPage() {
  const { toggle } = useTheme();
  const news = useNews();
  const items = news.data?.items ?? [];
  const sources = useMemo(() => {
    const bySource = new Map<string, number>();
    for (const item of items) bySource.set(item.source, (bySource.get(item.source) ?? 0) + 1);
    return [...bySource.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const updatedAt = news.data && Date.parse(news.data.updatedAt) > 0 ? news.data.updatedAt : null;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="news" onToggleTheme={toggle} />

      <PageHero
        eyebrow="Notícias"
        title="Notícias da SEFAZ e dos DF-e"
        width="max-w-7xl"
        intro={
          <>
            Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias da Receita Federal, da
            Fazenda e do Comitê Gestor do IBS sobre{' '}
            <DocNames names={['NF-e', 'NFC-e', 'CT-e', 'MDF-e']} last="," /> e os outros documentos
            fiscais eletrônicos, reunidos automaticamente de hora em hora a partir das fontes
            públicas oficiais.
          </>
        }
      />

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start"
      >
        <section aria-label="Publicações recentes" className="flex min-w-0 flex-col gap-4">
          {news.isLoading && <SkeletonLines lines={4} label="Carregando as publicações…" />}
          <LoadNotice query={news} what="as publicações" />
          {news.data &&
            (items.length > 0 ? (
              <NewsList items={items} />
            ) : (
              <p className="text-sm" style={dim}>
                {missingFileText(
                  'As notícias não estão disponíveis',
                  'O feed ainda não tem publicações. Ele é montado pela coleta e aparece aqui depois da primeira rodada.'
                )}
              </p>
            ))}
        </section>

        <aside className="flex flex-col gap-6">
          <PushToggle topic="NT" of="de Nota Técnica nova" when="sair uma Nota Técnica nova" />
          <FeedCard />
          <ClassTribCard />
          <AgendaCard />
          <NextMaintenance />
          <section className="flex flex-col gap-3 rounded-2xl border p-5 sm:p-6" style={card}>
            <h2 className="text-xl font-semibold">Fontes</h2>
            {sources.length > 0 ? (
              <ul className="flex flex-col gap-1.5 text-sm">
                {sources.map(([source, n]) => (
                  <li key={source} className="flex justify-between gap-3">
                    <span>{source}</span>
                    <span className="font-mono" style={dim}>
                      {n}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm" style={dim}>
                Portais da NF-e e do CT-e e notícias da Receita Federal, da Fazenda e do Comitê
                Gestor do IBS.
              </p>
            )}
            <p className="text-xs leading-relaxed" style={dim}>
              {updatedAt ? <>Feed atualizado em {formatNewsDate(updatedAt)}. </> : null}Os links
              levam às fontes oficiais; o monitor não guarda nem altera o conteúdo.
            </p>
          </section>
        </aside>
      </main>

      <Footer />
    </div>
  );
}
