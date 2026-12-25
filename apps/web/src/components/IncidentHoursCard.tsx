import { useMemo } from 'react';
import type { Incident } from '../lib/incidents.js';
import { hourLabel, incidentHours, peakHour } from '../lib/incidentHours.js';
import { pageHref } from '../lib/pages.js';
import { UF_NAME } from '../lib/labels.js';
import type { UF } from '@monitor-sefaz/catalog';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MARKS = [0, 6, 12, 18, 23];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A cor de uma casa do mapa de calor: mais vermelha quanto mais quedas. */
function cellColor(n: number, max: number): string {
  if (n === 0) return 'var(--surface-2)';
  const share = Math.round(20 + 80 * (n / max));
  return `color-mix(in srgb, var(--down) ${share}%, var(--surface-2))`;
}

/** A linha das horas embaixo do gráfico e em cima do mapa de calor. */
function HourAxis() {
  return (
    <div className="relative h-4 text-[11px]" style={dim} aria-hidden="true">
      {MARKS.map((h) => (
        <span
          key={h}
          className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
          style={{ left: `${((h + (h === 23 ? 1 : 0)) / 24) * 100}%` }}
        >
          {hourLabel(h)}
        </span>
      ))}
    </div>
  );
}

/**
 * "Horário que mais cai": em que hora do dia (horário de Brasília) começam as
 * quedas e instabilidades. Um gráfico de 24 colunas para o Brasil todo e, por
 * estado, uma faixa de 24 casas, mais vermelhas nas horas com mais quedas.
 */
export function IncidentHoursCard({
  incidents,
  since,
}: {
  incidents: readonly Incident[];
  /** Desde quando o arquivo de ocorrências cobre, para dizer o período. */
  since: number;
}) {
  const hours = useMemo(() => incidentHours(incidents), [incidents]);
  const peak = peakHour(hours.national);
  const maxNational = Math.max(1, ...hours.national);
  const rows = useMemo(
    () =>
      [...hours.byUf]
        .map(([uf, counts]) => ({ uf, counts, total: counts.reduce((a, b) => a + b, 0) }))
        .sort((a, b) => b.total - a.total || a.uf.localeCompare(b.uf)),
    [hours]
  );
  const maxCell = Math.max(1, ...rows.flatMap((r) => r.counts));
  const sinceText = new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo',
  }).format(since);

  const summary =
    peak === null
      ? 'Nenhuma queda registrada no período.'
      : `No Brasil, a hora com mais quedas é ${hourLabel(peak)}: ${hours.national[peak]} das ${hours.total} começaram entre ${hourLabel(peak)} e ${hourLabel((peak + 1) % 24)}.`;

  return (
    <section
      id="horario"
      aria-labelledby="horario-titulo"
      className="flex scroll-mt-20 flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <div>
        <h2 id="horario-titulo" className="text-xl font-semibold">
          Horário em que mais cai
        </h2>
        <p className="mt-1 text-xs leading-relaxed" style={dim}>
          A hora do dia, no horário de Brasília, em que começaram as quedas e instabilidades desde{' '}
          {sinceText}. No Brasil todo, uma queda do SVRS conta uma vez; em cada estado, conta para
          todos os que ele atende.
        </p>
      </div>

      <p className="text-sm font-medium">{summary}</p>

      {peak !== null && (
        <>
          <div className="flex flex-col gap-1.5">
            <div
              role="img"
              aria-label={summary}
              className="color-mark flex h-28 items-end gap-[2px] border-b sm:gap-1"
            >
              {HOURS.map((h) => {
                const n = hours.national[h]!;
                return (
                  <span
                    key={h}
                    title={`${hourLabel(h)}: ${plural(n, 'queda', 'quedas')}`}
                    className="flex h-full min-w-0 flex-1 flex-col justify-end"
                  >
                    <span
                      className="rounded-sm"
                      style={{
                        height: n === 0 ? '3px' : `${(n / maxNational) * 100}%`,
                        background:
                          n === 0 ? 'var(--border)' : h === peak ? 'var(--down)' : 'var(--slow)',
                      }}
                    />
                  </span>
                );
              })}
            </div>
            <HourAxis />
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Por estado</h3>
            <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.5rem] items-center gap-x-2">
              <span />
              <HourAxis />
              <span />
            </div>
            <ul className="flex flex-col" aria-label="Quedas por hora em cada estado">
              {rows.map(({ uf, counts, total }) => {
                const ufPeak = peakHour(counts)!;
                const label = `${UF_NAME[uf] ?? uf}: ${plural(total, 'queda', 'quedas')}, a maior parte às ${hourLabel(ufPeak)} (${counts[ufPeak]})`;
                return (
                  <li
                    key={uf}
                    className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.5rem] items-center gap-x-2"
                  >
                    <a
                      href={pageHref({ kind: 'uf', uf: uf as UF })}
                      className="flex min-h-6 items-center font-mono text-xs font-semibold hover:underline"
                      style={{ color: 'var(--link)' }}
                      title={label}
                    >
                      {uf}
                    </a>
                    <span role="img" aria-label={label} className="color-mark flex h-4 gap-px">
                      {counts.map((n, h) => (
                        <span
                          key={h}
                          title={`${uf}, ${hourLabel(h)}: ${plural(n, 'queda', 'quedas')}`}
                          className="min-w-0 flex-1 rounded-[2px]"
                          style={{ background: cellColor(n, maxCell) }}
                        />
                      ))}
                    </span>
                    <span className="text-right font-mono text-[11px]" style={dim}>
                      {hourLabel(ufPeak)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs" style={dim}>
              À direita, a hora com mais quedas no estado. Os estados sem queda no período não
              aparecem.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
