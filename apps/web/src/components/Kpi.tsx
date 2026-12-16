import type { ReactNode } from 'react';
import { Skeleton } from './Skeleton.js';

/**
 * Um número de destaque no topo das páginas: rótulo em cima, valor grande
 * embaixo. Fica dentro de um `<dl>`; enquanto o dado carrega (`loading`), um
 * esqueleto do mesmo tamanho ocupa o lugar, para a página não pular quando o
 * valor chega. "n/d" fica só para quando não há dado mesmo. Na faixa escura das
 * abas, --kpi-bg dá a caixa preenchida do protótipo.
 */
export function Kpi({
  label,
  small,
  loading,
  children,
}: {
  label: string;
  /** Ainda sem dado: mostra o esqueleto no lugar do valor. */
  loading?: boolean;
  /** Para valores em texto ("Nenhuma em 90 dias"), que pedem letra menor. */
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-[14px] border p-3.5 sm:p-4"
      style={{ background: 'var(--kpi-bg, transparent)' }}
    >
      <dt className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
        {label}
      </dt>
      <dd
        className={`flex min-h-[30px] items-end font-mono font-bold tracking-tight leading-none tabular-nums ${small ? 'text-lg sm:text-xl' : 'text-[22px] sm:text-[26px]'}`}
      >
        {loading ? (
          <Skeleton className={small ? 'h-[0.9em] w-[6em]' : 'h-[0.85em] w-[3.2em]'} />
        ) : (
          <span>{children}</span>
        )}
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
