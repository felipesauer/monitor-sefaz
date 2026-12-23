import { useEffect, useRef, useState } from 'react';
import {
  AGENDA,
  CONTINGENCY,
  HOME,
  INCIDENTS,
  INTEGRATIONS,
  NEWS,
  RANKING,
  pageHref,
  type Page,
} from '../lib/pages.js';

/** As abas do site, na ordem em que aparecem. */
const TABS: { page: Page; label: string }[] = [
  { page: HOME, label: 'Painel' },
  { page: CONTINGENCY, label: 'Contingência' },
  { page: INCIDENTS, label: 'Ocorrências' },
  { page: RANKING, label: 'Disponibilidade' },
  { page: NEWS, label: 'Notícias' },
  { page: AGENDA, label: 'Agenda' },
  { page: INTEGRATIONS, label: 'Integrações' },
];

export type SiteTab =
  'home' | 'contingency' | 'news' | 'agenda' | 'ranking' | 'incidents' | 'integrations';

/**
 * Abas do site, no cabeçalho de todas as páginas. São links comuns (cada aba é
 * uma página pré-renderizada), e a aba da página atual leva `aria-current`.
 * O `className` vem do cabeçalho, que decide onde as abas ficam em cada largura.
 */
export function SiteNav({ current, className }: { current?: SiteTab; className?: string }) {
  const list = useRef<HTMLUListElement>(null);
  // Em tela estreita as abas rolam de lado. Sem barra de rolagem, nada dizia
  // que havia mais à direita: um esmaecido na borda mostra que a lista continua,
  // e a aba atual entra na tela (em Notícias, ela ficava cortada).
  const [more, setMore] = useState(false);
  useEffect(() => {
    const ul = list.current;
    if (!ul) return;
    const active = ul.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && active.offsetLeft + active.offsetWidth > ul.clientWidth) {
      ul.scrollLeft = active.offsetLeft + active.offsetWidth - ul.clientWidth;
    }
    const update = () => setMore(ul.scrollLeft + ul.clientWidth < ul.scrollWidth - 1);
    update();
    ul.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(ul);
    return () => {
      ul.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [current]);
  const fade = more
    ? {
        maskImage: 'linear-gradient(to right, #000 calc(100% - 32px), transparent)',
        WebkitMaskImage: 'linear-gradient(to right, #000 calc(100% - 32px), transparent)',
      }
    : undefined;
  return (
    <nav aria-label="Seções do site" className={className}>
      <ul ref={list} className="no-scrollbar flex gap-1 overflow-x-auto" style={fade}>
        {TABS.map(({ page, label }) => {
          const active = page.kind === current;
          return (
            <li key={page.kind}>
              <a
                href={pageHref(page)}
                aria-current={active ? 'page' : undefined}
                className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium xl:px-2.5 transition-colors hover:bg-[var(--surface-2)]"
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
