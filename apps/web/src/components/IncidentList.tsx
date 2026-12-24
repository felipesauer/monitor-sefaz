import { STATE_META, stateTextColor } from './serviceState.js';
import { authorizerLabel, DOC_LABEL } from '../lib/labels.js';
import { incidentHref } from '../lib/incidentRecord.js';
import type { Incident } from '../lib/incidents.js';
import {
  dayKey,
  formatDateTime,
  formatDay,
  formatDuration,
  formatTime,
  formatTimeFrom,
} from '../lib/time.js';

interface IncidentListProps {
  incidents: Incident[];
  /** Mostra documento e autorizador em cada linha (na home); no painel do serviço, não. */
  showService?: boolean;
  /** Fim da janela (ms): calcula a duração das ocorrências em andamento. */
  now: number;
  emptyText: string;
  limit?: number;
  /** Nível do título de cada dia, para seguir a hierarquia de onde a lista entra. */
  headingLevel?: 3 | 4;
  /**
   * Põe em cada linha o link para o registro da ocorrência. Só para as que vêm do arquivo
   * de 90 dias: as do histórico têm o início cortado na janela e não batem com ele.
   */
  recordLinks?: boolean;
  /** A última leitura já é velha: a ocorrência aberta não pode ser dada como a de agora. */
  stale?: boolean;
  /** Com ele, o aviso de que há mais vira o botão "Carregar mais". */
  onMore?: () => void;
}

/**
 * Ocorrências agrupadas por dia (horário de Brasília), mais recentes primeiro:
 * o estado, o que caiu, de quando a quando e por quanto tempo.
 */
export function IncidentList({
  incidents,
  showService,
  headingLevel = 3,
  now,
  emptyText,
  limit = 20,
  onMore,
  recordLinks,
  stale = false,
}: IncidentListProps) {
  if (incidents.length === 0) {
    return (
      <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
        {emptyText}
      </p>
    );
  }
  const shown = incidents.slice(0, limit);
  const DayHeading = headingLevel === 4 ? 'h4' : 'h3';
  const days = new Map<string, Incident[]>();
  for (const incident of shown) {
    const key = dayKey(incident.end ?? now);
    days.set(key, [...(days.get(key) ?? []), incident]);
  }
  return (
    <div className="flex flex-col gap-4">
      {[...days.values()].map((list) => (
        <div key={dayKey(list[0]!.end ?? now)}>
          <DayHeading
            className="mb-1.5 text-xs font-semibold capitalize"
            style={{ color: 'var(--text-dim)' }}
          >
            {formatDay(list[0]!.end ?? now)}
          </DayHeading>
          <ul
            className="flex flex-col divide-y rounded-xl border"
            style={{ borderColor: 'var(--border)' }}
          >
            {list.map((incident) => {
              const meta = STATE_META[incident.state];
              const ongoing = incident.end === null;
              const span = (incident.end ?? now) - incident.start;
              const service = `${DOC_LABEL[incident.document] ?? incident.document} · ${authorizerLabel(incident.authorizer)}`;
              return (
                <li
                  key={`${incident.document}-${incident.authorizer}-${incident.start}`}
                  className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    {showService && (
                      <p className="text-sm font-semibold">
                        {service}
                        {incident.ufs.length > 1 && (
                          <span className="font-normal" style={{ color: 'var(--text-dim)' }}>
                            {' '}
                            · {incident.ufs.length} UFs
                          </span>
                        )}
                      </p>
                    )}
                    <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
                      {ongoing
                        ? `Desde ${formatTimeFrom(incident.start, now)}, ${stale ? `sem voltar até a última leitura (${formatDuration(span)})` : `em andamento há ${formatDuration(span)}`}`
                        : incident.lastReadAt !== undefined
                          ? `Desde ${formatTimeFrom(incident.start, incident.lastReadAt)}, sem leitura desde ${formatTime(incident.lastReadAt)} · ${formatDuration(span)} até essa leitura`
                          : `Das ${formatTimeFrom(incident.start, incident.end!)} às ${formatTime(incident.end!)} · ${formatDuration(span)}`}
                    </p>
                    {showService && incident.ufs.length > 1 && (
                      <p
                        className="mt-0.5 truncate font-mono text-[11px]"
                        style={{ color: 'var(--text-dim)' }}
                      >
                        {incident.ufs.join(' ')}
                      </p>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    {recordLinks && (
                      <a
                        href={incidentHref(incident)}
                        className="py-1 text-xs font-semibold hover:underline"
                        style={{ color: 'var(--link)' }}
                      >
                        Ver registro{' '}
                        <span className="sr-only">
                          de {service}, {formatDateTime(incident.start)}
                        </span>
                      </a>
                    )}
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        background: `color-mix(in srgb, ${meta.color} 14%, transparent)`,
                        color: stateTextColor(meta.color),
                      }}
                    >
                      {ongoing && !stale ? `${meta.label} agora` : meta.label}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {incidents.length > shown.length &&
        (onMore ? (
          <button
            type="button"
            onClick={onMore}
            className="self-center rounded-lg border px-4 py-2 text-sm font-semibold transition-colors hover:bg-[var(--surface-2)]"
            style={{ borderColor: 'var(--border)' }}
          >
            Carregar mais
            <span className="ml-1.5 font-normal" style={{ color: 'var(--text-dim)' }}>
              ({incidents.length - shown.length} restantes)
            </span>
          </button>
        ) : (
          <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
            Mais {incidents.length - shown.length} ocorrências no período.
          </p>
        ))}
    </div>
  );
}
