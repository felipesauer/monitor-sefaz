import type { ReactNode } from 'react';
import type { MaintenanceFileDTO, MaintenanceNoticeDTO } from '@monitor-sefaz/contracts';
import { Wrench } from 'lucide-react';
import { useHydrated } from '../hooks/useHydrated.js';
import { useNow } from '../hooks/useNow.js';
import { useMaintenance } from '../hooks/useStatus.js';
import { DOC_LABEL } from '../lib/labels.js';
import {
  WINDOW_HOURS,
  announcedOutages,
  outageWhen,
  sundayWindow,
  type AnnouncedOutage,
  type SundayWindow,
} from '../lib/maintenance.js';
import { formatNewsDate, safeNewsLink } from '../lib/news.js';
import { CONTINGENCY, pageHref } from '../lib/pages.js';
import { formatDay, formatTimeFrom } from '../lib/time.js';
import { DocNames } from './DocNames.js';
import { stateTextColor } from './serviceState.js';

/** Quantas paradas a faixa mostra; as outras ficam na página de notícias. */
const MAX_OUTAGES = 3;
const MAX_NOTICES = 2;

/** O espaço da linha discreta, para a página não pular quando ela chega. */
const LINE = 'min-h-12 text-xs sm:min-h-4';

/**
 * A manutenção do SVRS: as paradas anunciadas nos avisos dele e a janela de domingo
 * (7h às 9h), de acordo com o que o quadro do portal diz. Depende do relógio e do
 * `maintenance.json`, então só aparece depois da hidratação. Com `document`, só o que é
 * daquele documento.
 */
export function MaintenanceNotice({ document }: { document?: string }) {
  const hydrated = useHydrated();
  const maintenance = useMaintenance();
  const now = useNow();
  if (!hydrated || maintenance.isPending) return <p className={LINE} aria-hidden="true" />;
  return <MaintenanceNoticeView file={maintenance.data} now={now} document={document} />;
}

interface MaintenanceNoticeViewProps {
  /** Sem o arquivo (ou com ele ilegível), vale a janela de sempre. */
  file: MaintenanceFileDTO | null | undefined;
  now: number;
  document?: string | undefined;
}

export function MaintenanceNoticeView({ file, now, document }: MaintenanceNoticeViewProps) {
  const outages = announcedOutages(file, now, document);
  const window = sundayWindow(file, now);
  const notices = (file?.notices ?? []).filter(
    (notice) => !document || (notice.documents as string[]).includes(document)
  );
  return (
    <div className="flex flex-col gap-2">
      {outages.slice(0, MAX_OUTAGES).map((item) => (
        <Banner key={item.outage.id} live={item.now}>
          <OutageText {...item} />
        </Banner>
      ))}
      {window.now && window.status !== 'clear' ? (
        <Banner live>
          <SundayText window={window} now={now} />
        </Banner>
      ) : (
        <p
          className={`flex items-start gap-1.5 ${LINE}`}
          style={{ color: 'var(--text-dim)' }}
          data-testid="janela-svrs"
        >
          <Wrench className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {window.status === 'clear' ? (
              <>
                Sem manutenção do SVRS prevista para {formatDay(window.start)}, segundo o portal
                dele (lido às {formatTimeFrom(window.readAt!, now)}).{' '}
              </>
            ) : (
              <>
                Manutenção programada do SVRS: domingos, {WINDOW_HOURS} (horário de Brasília).
                Próxima: {formatDay(window.start)}. <PortalText window={window} now={now} />
              </>
            )}
            <ContingencyLink />
          </span>
        </p>
      )}
      {notices.slice(0, MAX_NOTICES).map((notice) => (
        <p
          key={`${notice.publishedAt} ${notice.title}`}
          className="pl-5 text-xs [overflow-wrap:anywhere]"
          style={{ color: 'var(--text-dim)' }}
        >
          <UndatedNotice notice={notice} />
        </p>
      ))}
    </div>
  );
}

/**
 * Só as faixas, sem a linha discreta: as paradas anunciadas que atingem algum dos
 * `documents` e a manutenção de domingo enquanto ela acontece. Para as páginas que não são
 * sobre a manutenção, mas onde a queda que ela causa aparece. Sem nada a avisar, some.
 */
export function MaintenanceBanners({ documents }: { documents: readonly string[] }) {
  const hydrated = useHydrated();
  const maintenance = useMaintenance();
  const now = useNow();
  if (!hydrated || maintenance.isPending || documents.length === 0) return null;
  const outages = announcedOutages(maintenance.data, now)
    .filter(({ outage }) => (outage.documents as string[]).some((d) => documents.includes(d)))
    .slice(0, MAX_OUTAGES);
  const window = sundayWindow(maintenance.data, now);
  const inWindow = window.now && window.status !== 'clear';
  if (outages.length === 0 && !inWindow) return null;
  return (
    <div className="flex flex-col gap-2">
      {outages.map((item) => (
        <Banner key={item.outage.id} live={item.now}>
          <OutageText {...item} />
        </Banner>
      ))}
      {inWindow && (
        <Banner live>
          <SundayText window={window} now={now} />
        </Banner>
      )}
    </div>
  );
}

/** A manutenção de domingo, no horário dela. */
function SundayText({ window, now }: { window: SundayWindow; now: number }) {
  return (
    <>
      <strong>O SVRS está em manutenção programada agora</strong> (domingo, {WINDOW_HOURS}).
      Lentidão e quedas nos estados atendidos por ele são esperadas nesse intervalo.{' '}
      <PortalText window={window} now={now} />
      <ContingencyLink />
    </>
  );
}

/** A faixa de aviso. `live` anuncia a mudança para quem usa leitor de tela. */
function Banner({ live, children }: { live: boolean; children: ReactNode }) {
  return (
    <p
      className="flex items-start gap-2 rounded-xl border p-3 text-sm"
      role={live ? 'status' : undefined}
      style={{
        background: 'color-mix(in srgb, var(--slow) 10%, var(--surface))',
        borderColor: 'color-mix(in srgb, var(--slow) 40%, var(--border))',
      }}
    >
      <Wrench
        className="mt-0.5 h-4 w-4 shrink-0"
        style={{ color: stateTextColor('var(--slow)') }}
        aria-hidden="true"
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

/** Uma parada anunciada: quando, para quais documentos e o aviso de onde saiu. */
export function OutageText({ outage, now }: AnnouncedOutage) {
  const docs = <DocNames names={outage.documents.map((doc) => DOC_LABEL[doc] ?? doc)} />;
  return (
    <>
      {now ? (
        <>
          <strong>Agora é o horário de uma parada anunciada pelo SVRS</strong> para {docs}:{' '}
          {outageWhen(outage)}. Lentidão e quedas são esperadas nesse intervalo.
        </>
      ) : (
        <>
          <strong>Parada anunciada pelo SVRS</strong> para {docs}: {outageWhen(outage)}.
        </>
      )}{' '}
      Aviso do portal: <NoticeLink notice={outage} />
    </>
  );
}

/** Um aviso de que não deu para tirar a data: só o título, sem dizer quando é. */
export function UndatedNotice({ notice }: { notice: MaintenanceNoticeDTO }) {
  return (
    <>
      Aviso do portal do SVRS que fala de manutenção ou parada, de{' '}
      {formatNewsDate(notice.publishedAt)}: <NoticeLink notice={notice} />
    </>
  );
}

function NoticeLink({ notice }: { notice: MaintenanceNoticeDTO }) {
  const href = safeNewsLink(notice.link);
  if (!href) return <>{notice.title}</>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold underline"
      style={{ color: 'var(--link)' }}
    >
      {notice.title}
    </a>
  );
}

/** O que o quadro do portal diz, com as palavras dele, quando não é a frase conhecida. */
export function PortalText({ window, now }: { window: SundayWindow; now: number }) {
  if (window.text === null || window.readAt === null) return null;
  return (
    <>
      O portal do SVRS diz: “{window.text}” (lido às {formatTimeFrom(window.readAt, now)}).{' '}
    </>
  );
}

/** Na manutenção, quem emite pelo SVRS recorre à contingência: o atalho do protótipo. */
function ContingencyLink() {
  return (
    <a
      href={pageHref(CONTINGENCY)}
      className="whitespace-nowrap font-semibold hover:underline"
      style={{ color: 'var(--link)' }}
    >
      Ver contingência
    </a>
  );
}
