import type { ReactNode } from 'react';

/**
 * Um número de destaque no topo das páginas: rótulo em cima, valor grande
 * embaixo. Fica dentro de um `<dl>`; sem dado ainda, recebe "n/d" no mesmo
 * lugar, para a página não pular quando o valor chega. Na faixa escura das
 * abas, --kpi-bg dá a caixa preenchida do protótipo.
 */
export function Kpi({
  label,
  small,
  children,
}: {
  label: string;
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
        <span>{children}</span>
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
