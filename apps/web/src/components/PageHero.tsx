import type { ReactNode } from 'react';

/**
 * O topo das abas (Contingência, Ocorrências, Disponibilidade e Notícias), no
 * mesmo desenho da página do estado: uma faixa clara com o nome da aba, o
 * título, o texto de apresentação e, quando a aba tem, os números do momento.
 */
export function PageHero({
  eyebrow,
  title,
  intro,
  width = 'max-w-7xl',
  children,
}: {
  /** O nome curto da aba, acima do título. */
  eyebrow: string;
  title: string;
  intro: ReactNode;
  /** A largura do conteúdo da página, para a faixa alinhar com ele. */
  width?: string;
  /** Os números do momento, num `<dl>` de `Kpi`. */
  children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="page-title"
      className="border-b"
      style={{ background: 'var(--surface)' }}
    >
      <div className={`mx-auto flex ${width} flex-col gap-3 px-4 py-6 sm:py-7`}>
        <p
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--link)' }}
        >
          {eyebrow}
        </p>
        <h1 id="page-title" className="text-2xl font-bold leading-tight sm:text-[34px]">
          {title}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
          {intro}
        </p>
        {children && <div className="mt-2">{children}</div>}
      </div>
    </section>
  );
}
