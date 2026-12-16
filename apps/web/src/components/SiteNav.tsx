import { CONTINGENCY, HOME, INCIDENTS, NEWS, RANKING, pageHref, type Page } from '../lib/pages.js';

/** As abas do site, na ordem em que aparecem. */
const TABS: { page: Page; label: string }[] = [
  { page: HOME, label: 'Painel' },
  { page: CONTINGENCY, label: 'Contingência' },
  { page: INCIDENTS, label: 'Ocorrências' },
  { page: RANKING, label: 'Disponibilidade' },
  { page: NEWS, label: 'Notícias' },
];

export type SiteTab = 'home' | 'contingency' | 'news' | 'ranking' | 'incidents';

/**
 * Abas do site, no cabeçalho de todas as páginas. São links comuns (cada aba é
 * uma página pré-renderizada), e a aba da página atual leva `aria-current`.
 * O `className` vem do cabeçalho, que decide onde as abas ficam em cada largura.
 */
export function SiteNav({ current, className }: { current?: SiteTab; className?: string }) {
  return (
    <nav aria-label="Seções do site" className={className}>
      <ul className="no-scrollbar flex gap-1 overflow-x-auto">
        {TABS.map(({ page, label }) => {
          const active = page.kind === current;
          return (
            <li key={page.kind}>
              <a
                href={pageHref(page)}
                aria-current={active ? 'page' : undefined}
                className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors hover:bg-[var(--surface-2)]"
                style={
                  active
                    ? { background: 'var(--tab-active-bg)', color: 'var(--tab-active-text)' }
                    : { color: 'var(--text-dim)' }
                }
              >
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
