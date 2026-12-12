import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { NewsItemDTO } from '@monitor-sefaz/contracts';
import { DOC_LABEL } from '../lib/labels.js';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABEL,
  NO_NEWS_FILTER,
  filterNews,
  newsDateLabel,
  safeNewsLink,
  type NewsFilter,
} from '../lib/news.js';
import { DOCUMENTS } from '../lib/ufFacts.js';

interface Props {
  items: NewsItemDTO[];
  /** Quantos itens mostrar antes de "Mostrar mais". */
  readonly pageSize?: number;
}

const chipStyle = (active: boolean) =>
  active
    ? { background: 'var(--accent)', color: '#fff' }
    : { background: 'var(--surface-2)', color: 'var(--text-dim)' };

/**
 * Lista do feed de notícias, com filtro por categoria e por documento.
 * Prop-driven, como o card de Notas Técnicas: a página injeta o feed. Os
 * filtros só mostram as categorias e os documentos que aparecem no feed.
 */
export function NewsList({ items, pageSize = 30 }: Props) {
  const [filter, setFilter] = useState<NewsFilter>(NO_NEWS_FILTER);
  const [shown, setShown] = useState(pageSize);

  const categories = useMemo(
    () => NEWS_CATEGORIES.filter((c) => items.some((i) => i.category === c)),
    [items]
  );
  const documents = useMemo(
    () => DOCUMENTS.filter((d) => items.some((i) => i.documents.includes(d))),
    [items]
  );
  const filtered = useMemo(() => filterNews(items, filter), [items, filter]);

  const update = (next: Partial<NewsFilter>) => {
    setFilter((f) => ({ ...f, ...next }));
    setShown(pageSize);
  };

  const chip = (key: string, label: string, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="rounded-md px-3 py-1.5 text-xs font-semibold transition-colors"
      style={chipStyle(active)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {categories.length > 1 && (
        <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-1.5">
          {chip('ALL', 'Tudo', filter.category === 'ALL', () => update({ category: 'ALL' }))}
          {categories.map((c) =>
            chip(c, NEWS_CATEGORY_LABEL[c].many, filter.category === c, () =>
              update({ category: c })
            )
          )}
        </div>
      )}
      {documents.length > 1 && (
        <div role="group" aria-label="Filtrar por documento" className="flex flex-wrap gap-1.5">
          {chip('ALL', 'Todos os documentos', filter.document === 'ALL', () =>
            update({ document: 'ALL' })
          )}
          {documents.map((d) =>
            chip(d, DOC_LABEL[d] ?? d, filter.document === d, () => update({ document: d }))
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Nenhuma publicação com esse filtro.
        </p>
      ) : (
        <ul className="flex flex-col">
          {filtered.slice(0, shown).map((item) => {
            const href = safeNewsLink(item.link);
            return (
              <li key={item.id} className="border-t py-3 text-sm leading-relaxed">
                <div
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                  style={{ color: 'var(--text-dim)' }}
                >
                  <span
                    className="rounded px-1.5 py-0.5 font-semibold"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    {NEWS_CATEGORY_LABEL[item.category].one}
                  </span>
                  <span>{newsDateLabel(item)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.source}</span>
                  {item.documents.length > 0 && (
                    <span className="font-mono">
                      {item.documents.map((d) => DOC_LABEL[d] ?? d).join(' · ')}
                    </span>
                  )}
                </div>
                <p className="mt-1 font-medium">
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                      style={{ color: 'var(--link)' }}
                    >
                      {item.title}
                      <ExternalLink className="ml-1 inline h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : (
                    item.title
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + pageSize)}
          className="self-start rounded-md border px-3 py-1.5 text-xs font-semibold"
          style={{ background: 'var(--surface)' }}
        >
          Mostrar mais ({filtered.length - shown})
        </button>
      )}
    </div>
  );
}
