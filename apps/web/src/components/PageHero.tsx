import type { CSSProperties, ReactNode } from 'react';

/**
 * Dentro da faixa escura, quem usa --text-dim e --border passa a usar os tons
 * da faixa, como no topo da home: o fio entre os números da faixa sai daí.
 */
const DARK_SCOPE = {
  background: 'var(--hero-bg)',
  color: 'var(--hero-text)',
  '--text': 'var(--hero-text)',
  '--text-dim': 'var(--hero-dim)',
  '--border': 'var(--hero-surface)',
} as CSSProperties;

/**
 * O topo das abas (Contingência, Ocorrências, Disponibilidade e Notícias), como
 * no protótipo: uma faixa escura com o caminho ("Painel / Ocorrências"), o
 * título, o texto de apresentação e, quando a aba tem, a faixa de números com
 * o contexto de cada um.
 */
export function PageHero({
  eyebrow,
  title,
  intro,
  width = 'max-w-7xl',
  children,
}: {
  /** O nome curto da aba, no fim do caminho acima do título. */
  eyebrow: string;
  title: string;
  intro: ReactNode;
  /** A largura do conteúdo da página, para a faixa alinhar com ele. */
  width?: string;
  /** Os números do momento, numa `KpiStrip`. */
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby="page-title" style={DARK_SCOPE}>
      <div className={`mx-auto flex ${width} flex-col gap-5 px-4 pb-7 pt-6 sm:pb-8 sm:pt-8`}>
        <nav aria-label="Caminho" className="text-[13px]" style={{ color: 'var(--hero-dim)' }}>
          <a
            className="underline decoration-1 underline-offset-2"
            href={import.meta.env.BASE_URL}
            style={{ color: 'var(--hero-text)' }}
          >
            Painel
          </a>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{eyebrow}</span>
        </nav>
        <div className="flex max-w-3xl flex-col gap-2.5">
          <h1
            id="page-title"
            className="text-[28px] font-bold leading-[1.12] tracking-tight sm:text-[38px]"
          >
            {title}
          </h1>
          <p
            className="text-[15px] leading-relaxed sm:text-base"
            style={{ color: 'var(--hero-dim)' }}
          >
            {intro}
          </p>
        </div>
        {children}
      </div>
    </section>
  );
}
