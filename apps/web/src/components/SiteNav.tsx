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
 */
export function SiteNav({ current }: { current?: SiteTab }) {
  return (
    <nav aria-label="Seções do site" className="mx-auto max-w-7xl px-4">
      <ul className="-mb-px flex gap-1 overflow-x-auto">
        {TABS.map(({ page, label }) => {
          const active = page.kind === current;
          return (
            <li key={page.kind}>
              <a
                href={pageHref(page)}
                aria-current={active ? 'page' : undefined}
                className="inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition-colors"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--text)' : 'var(--text-dim)',
                }}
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
