import { useState } from 'react';
import type { UF } from '@monitor-sefaz/catalog';
import { BR_PATHS, BR_VIEWBOX } from '../lib/brazilGeo.js';
import { UF_NAME } from '../lib/labels.js';
import { formatUptime } from '../lib/monthlyReport.js';
import { pageHref } from '../lib/pages.js';
import type { RankingRow } from '../lib/ranking.js';
import { useHydrated } from '../hooks/useHydrated.js';

/**
 * Cor do estado no mapa: do vermelho no piso da escala ao verde em 100%,
 * passando pelo amarelo no meio. Abaixo do piso fica no vermelho.
 */
export function uptimeScaleColor(percent: number, floor: number): string {
  const t = Math.max(0, Math.min(1, (percent - floor) / (100 - floor || 1)));
  if (t < 0.5) {
    return `color-mix(in oklab, var(--slow) ${Math.round(t * 200)}%, var(--down))`;
  }
  return `color-mix(in oklab, var(--ok) ${Math.round((t - 0.5) * 200)}%, var(--slow))`;
}

interface UptimeMapProps {
  rows: readonly RankingRow[];
  /** Piso da escala de cor, o mesmo das barras da página. */
  floor: number;
}

/**
 * O ranking do mês no mapa do Brasil: cada estado pintado pela parcela do mês
 * em que ficou no ar, com o número ao passar o mouse e um link para a página
 * dele. Os paths só entram depois da hidratação, como no mapa da home.
 */
export function UptimeMap({ rows, floor }: UptimeMapProps) {
  const paths: Record<string, string> = useHydrated() ? BR_PATHS : {};
  const [hovered, setHovered] = useState<UF | null>(null);
  const byUf = new Map(rows.map((row) => [row.uf, row.overall.percent]));
  const label = (uf: UF): string => {
    const value = byUf.get(uf);
    return `${UF_NAME[uf] ?? uf}: ${value === undefined ? 'sem leitura no mês' : `${formatUptime(value)} no ar`}`;
  };
  const floorText = `${String(floor).replace('.', ',')}%`;

  return (
    <div className="flex flex-col gap-3">
      <p className="min-h-5 text-sm font-semibold" aria-live="polite">
        {hovered ? (
          label(hovered)
        ) : (
          <>
            <span className="pointer-coarse:hidden">
              Passe o mouse num estado para ver o número.
            </span>
            <span className="hidden pointer-coarse:inline">
              Toque num estado para abrir a página dele.
            </span>
          </>
        )}
      </p>
      <svg
        viewBox={BR_VIEWBOX}
        className="mx-auto block h-auto w-full max-w-[420px]"
        role="group"
        aria-label="Disponibilidade de cada estado no mês"
        onMouseLeave={() => setHovered(null)}
      >
        {Object.entries(paths).map(([key, d]) => {
          const uf = key as UF;
          const value = byUf.get(uf);
          return (
            <a
              key={uf}
              href={pageHref({ kind: 'uf', uf })}
              aria-label={label(uf)}
              className="outline-none"
              onMouseEnter={() => setHovered(uf)}
              onFocus={() => setHovered(uf)}
              onBlur={() => setHovered(null)}
            >
              <path
                d={d}
                className="cursor-pointer transition-[stroke] duration-150 motion-reduce:transition-none"
                style={{
                  fill: value === undefined ? 'var(--surface-2)' : uptimeScaleColor(value, floor),
                  stroke: hovered === uf ? 'var(--text)' : 'var(--surface)',
                  strokeWidth: hovered === uf ? 1.6 : 0.8,
                }}
              />
            </a>
          );
        })}
      </svg>
      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        <span className="font-mono">{floorText}</span>
        <span
          className="color-mark h-2 flex-1 rounded-full"
          aria-hidden
          style={{
            background: 'linear-gradient(90deg, var(--down), var(--slow), var(--ok))',
          }}
        />
        <span className="font-mono">100%</span>
      </div>
    </div>
  );
}
