import type { IncidentDay } from '../lib/incidentArchive.js';

const DOWN = 'var(--down)';
const SLOW = 'var(--slow)';

/**
 * "Ocorrências por dia": uma coluna por dia, empilhando quedas e
 * instabilidades. A altura é relativa ao dia com mais.
 */
export function IncidentDayChart({ days }: { days: readonly IncidentDay[] }) {
  const max = Math.max(1, ...days.map((d) => d.down + d.slow));
  const total = days.reduce((n, d) => n + d.down + d.slow, 0);
  const peak = days.reduce<IncidentDay | null>(
    (p, d) => (d.down + d.slow > (p ? p.down + p.slow : 0) ? d : p),
    null
  );
  const marks = days.length > 1 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [0];
  const summary =
    total === 0
      ? `Nenhuma ocorrência nos ${days.length} dias.`
      : `${total} ${total === 1 ? 'ocorrência' : 'ocorrências'} em ${days.length} dias; o dia com mais foi ${peak!.label}, com ${peak!.down + peak!.slow}.`;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={summary}
        className="color-mark flex h-32 items-end gap-[2px] border-b sm:gap-1"
      >
        {days.map((d) => {
          const n = d.down + d.slow;
          return (
            <span
              key={d.key}
              title={`${d.label}: ${d.down} fora do ar, ${d.slow} instáveis`}
              className="flex h-full min-w-0 flex-1 flex-col-reverse gap-px"
            >
              {n === 0 ? (
                <span className="h-[3px] rounded-sm" style={{ background: 'var(--border)' }} />
              ) : (
                <>
                  {d.down > 0 && (
                    <span
                      className="rounded-sm"
                      style={{ height: `${(d.down / max) * 100}%`, background: DOWN }}
                    />
                  )}
                  {d.slow > 0 && (
                    <span
                      className="rounded-sm"
                      style={{ height: `${(d.slow / max) * 100}%`, background: SLOW }}
                    />
                  )}
                </>
              )}
            </span>
          );
        })}
      </div>
      <div className="flex justify-between text-xs" style={{ color: 'var(--text-dim)' }}>
        {marks.map((i) => (
          <span key={i}>{i === days.length - 1 ? 'hoje' : days[i]!.label}</span>
        ))}
      </div>
    </div>
  );
}

/** A legenda do gráfico: as duas cores e o que contam. */
export function IncidentDayLegend() {
  return (
    <div className="flex gap-3 text-xs" style={{ color: 'var(--text-dim)' }}>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="color-mark h-2.5 w-2.5 rounded-[3px]"
          style={{ background: DOWN }}
        />
        Fora do ar
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="color-mark h-2.5 w-2.5 rounded-[3px]"
          style={{ background: SLOW }}
        />
        Instável
      </span>
    </div>
  );
}
