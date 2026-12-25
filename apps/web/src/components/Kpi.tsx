import type { ReactNode } from 'react';
import type { ServiceStateValue } from '@monitor-sefaz/contracts';
import { Skeleton } from './Skeleton.js';
import { STATE_META, stateTextColor } from './serviceState.js';

/**
 * A faixa de números do topo das páginas: uma linha só, sem caixas, com um fio
 * entre os números (dois por linha no celular, quatro do tablet deitado em
 * diante). Cada número traz embaixo o seu contexto (a comparação com ontem, o
 * mini gráfico, quem está com problema), em vez de ficar solto.
 */
export function KpiStrip({ children }: { children: ReactNode }) {
  return <dl className="kpi-strip">{children}</dl>;
}

export type KpiTone = 'ok' | 'warn' | 'bad';

const TONE_COLOR: Record<KpiTone, string> = {
  ok: stateTextColor('var(--ok)'),
  warn: stateTextColor('var(--slow)'),
  bad: stateTextColor('var(--down)'),
};

/** A cor de texto de um tom (o "Nenhum" verde, o "0,3 pp abaixo" vermelho). */
export function toneColor(tone: KpiTone): string {
  return TONE_COLOR[tone];
}

/**
 * Um número da faixa: rótulo em cima, valor grande e, embaixo, uma linha de
 * contexto. Enquanto o dado carrega (`loading`), esqueletos do mesmo tamanho
 * ocupam o valor e o contexto, para a página não pular quando eles chegam.
 * "n/d" fica só para quando não há dado mesmo.
 */
export function Kpi({
  label,
  small,
  text,
  loading,
  tone,
  context,
  children,
}: {
  label: string;
  /** Ainda sem dado: mostra o esqueleto no lugar do valor e do contexto. */
  loading?: boolean;
  /** Para valores em texto ("Nenhuma em 90 dias"), que pedem letra menor. */
  small?: boolean;
  /**
   * Um nome ("Mato Grosso do Sul") em vez de um número: usa a letra dos
   * títulos, mais estreita que a monoespaçada, para caber sem cortar.
   */
  text?: boolean;
  /** Pinta o valor: verde para "Nenhum", vermelho quando há problema. */
  tone?: KpiTone;
  /** A linha embaixo do valor: comparação, mini gráfico ou quem. */
  context?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <dt className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
        {label}
      </dt>
      <dd
        className={`flex min-h-[30px] items-end font-bold tracking-tight leading-none tabular-nums ${text ? 'font-display' : 'font-mono'} ${small ? 'text-lg sm:text-xl' : 'text-[24px] sm:text-[30px]'}`}
        style={tone && !loading ? { color: TONE_COLOR[tone] } : undefined}
      >
        {loading ? (
          <Skeleton className={small ? 'h-[0.9em] w-[6em]' : 'h-[0.85em] w-[3.2em]'} />
        ) : (
          <span
            // Quebra a linha em vez de cortar: no celular, o fim do texto sumia.
            className={`min-w-0 break-words ${small ? 'leading-tight' : ''}`}
          >
            {children}
          </span>
        )}
      </dd>
      <dd
        className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5"
        style={{ color: 'var(--text-dim)' }}
      >
        {loading ? <Skeleton className="h-[0.8em] w-[9em]" label="" /> : context}
      </dd>
    </div>
  );
}

/** A unidade ao lado do número ("ms", "/ 6"), menor e apagada. */
export function KpiUnit({ children }: { children: ReactNode }) {
  return (
    <span className="text-sm font-semibold" style={{ color: 'var(--text-dim)' }}>
      {children}
    </span>
  );
}

/**
 * As últimas 24 horas em blocos de 1 hora, cada um na cor do pior estado da
 * hora (cinza sem leitura). Cabe na linha de contexto de um número.
 */
export function HourStrip({
  states,
  label,
}: {
  states: readonly (ServiceStateValue | null)[];
  label: string;
}) {
  return (
    <span role="img" aria-label={label} className="color-mark flex h-3 w-[96px] shrink-0 gap-px">
      {states.map((state, i) => (
        <span
          key={i}
          className="h-full flex-1 rounded-[1px]"
          style={{
            background: state ? STATE_META[state].color : 'var(--border)',
          }}
        />
      ))}
    </span>
  );
}

/**
 * Mini gráfico de linha para a linha de contexto: o tempo de acesso hora a
 * hora. Horas sem medida saem da linha.
 */
export function MiniLine({ values, label }: { values: readonly (number | null)[]; label: string }) {
  const known = values
    .map((v, i) => [i, v] as const)
    .filter((p): p is readonly [number, number] => p[1] !== null);
  if (known.length < 2) return null;
  const nums = known.map(([, v]) => v);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const W = 100;
  const H = 20;
  const last = values.length - 1 || 1;
  const d = known
    .map(([i, v], k) => {
      const x = (i / last) * W;
      const y = max === min ? H / 2 : H - 2 - ((v - min) / span) * (H - 4);
      return `${k === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-5 w-[72px] shrink-0"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
