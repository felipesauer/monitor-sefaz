import type { Incident } from '../lib/incidents.js';
import { authorizerLabel, DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { INCIDENTS, pageHref } from '../lib/pages.js';
import { dayKey, formatDate, formatDay, formatDuration, formatTime } from '../lib/time.js';
import { STATE_META, STATE_PHRASE } from './serviceState.js';
import { SkeletonLines } from './Skeleton.js';

/** Como ela terminou: a volta, com o dia só quando não é o do começo, ou a falta de leitura. */
function endText({ start, end, lastReadAt }: Incident): string {
  if (end === null) return 'Ainda em andamento.';
  const sameDay = dayKey(end) === dayKey(start);
  if (lastReadAt !== undefined) {
    return `Sem leitura desde ${sameDay ? '' : `${formatDate(end)} às `}${formatTime(end)}.`;
  }
  return `Voltou ${sameDay ? '' : `em ${formatDate(end)} `}às ${formatTime(end)}.`;
}

/**
 * As três ocorrências mais recentes da home, como no protótipo: a bolinha na
 * cor do estado, o que aconteceu, quem foi afetado e quando, com o link para
 * a aba Ocorrências.
 */
export function RecentIncidents({
  incidents,
  now,
  loading,
  error,
  limit = 3,
}: {
  incidents: readonly Incident[];
  /** Fim da janela (ms): a duração das ocorrências em andamento. */
  now: number;
  loading?: boolean;
  /** As ocorrências não carregaram: não dá para dizer que não houve queda. */
  error?: boolean;
  limit?: number;
}) {
  const shown = incidents.slice(0, limit);
  return (
    <section
      className="flex min-w-0 flex-col gap-3.5 rounded-2xl border p-5 sm:p-6"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
      aria-labelledby="ocorrencias-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="ocorrencias-title" className="font-display text-xl font-semibold">
          Ocorrências recentes
        </h2>
        <a
          className="text-sm font-semibold hover:underline"
          href={pageHref(INCIDENTS)}
          style={{ color: 'var(--link)' }}
        >
          Ver todas
        </a>
      </div>
      {loading ? (
        <SkeletonLines lines={3} label="Carregando as ocorrências…" />
      ) : error ? (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Não foi possível carregar as ocorrências das últimas 72 horas.
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Nenhuma queda ou instabilidade nas últimas 72 horas.
        </p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((i) => {
            const ongoing = i.end === null;
            const span = formatDuration((i.end ?? now) - i.start);
            const doc = DOC_LABEL[i.document] ?? i.document;
            const where =
              i.ufs.length === 1
                ? `Afetou ${UF_NAME[i.ufs[0]!] ?? i.ufs[0]}`
                : `Afetou ${i.ufs.length} estados (${i.ufs.join(', ')})`;
            return (
              <li
                key={`${i.document}-${i.authorizer}-${i.start}`}
                className="grid grid-cols-[12px_minmax(0,1fr)] gap-x-3.5 gap-y-1 border-t py-3 sm:grid-cols-[12px_minmax(0,1fr)_auto]"
                style={{ borderColor: 'var(--border)' }}
              >
                <span
                  className="mt-[5px] h-2.5 w-2.5 rounded-full"
                  style={{ background: STATE_META[i.state].color }}
                  aria-hidden="true"
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">
                    {doc} {STATE_PHRASE[i.state]} · {authorizerLabel(i.authorizer)}
                  </span>
                  <span className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
                    {where}. {endText(i)}
                  </span>
                </div>
                <span
                  className="col-start-2 whitespace-nowrap text-[13px] sm:col-start-3"
                  style={{ color: 'var(--text-dim)' }}
                >
                  {ongoing ? 'agora' : `${formatDay(i.start)}, ${formatTime(i.start)}`} · {span}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && incidents.length > shown.length && (
        <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
          Mais {incidents.length - shown.length} nas últimas 72 horas.
        </p>
      )}
    </section>
  );
}
