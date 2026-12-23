import type { CSSProperties } from 'react';

/**
 * Bloco cinza que pulsa no lugar de um valor que ainda não chegou. O leitor de
 * tela ouve o `label` (por padrão "Carregando…"); quem vê enxerga só o bloco,
 * do tamanho do valor, para a página não pular quando o dado chega. A cor sai
 * do texto em volta, então serve na faixa escura do topo e nos cartões claros.
 */
export function Skeleton({
  className = '',
  style,
  label = 'Carregando…',
}: {
  className?: string;
  style?: CSSProperties;
  /** Texto para leitor de tela. Vazio quando outro elemento já avisa. */
  label?: string;
}) {
  return (
    <span className="inline-flex max-w-full align-middle">
      <span aria-hidden className={`skeleton block rounded-md ${className}`} style={style} />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** Algumas linhas de esqueleto no lugar de uma lista ou de um parágrafo. */
export function SkeletonLines({
  lines = 3,
  label = 'Carregando…',
  className = '',
}: {
  lines?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-2.5 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className="skeleton block h-3.5 rounded-md"
          style={{ width: `${[92, 76, 84, 64][i % 4]}%` }}
        />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
