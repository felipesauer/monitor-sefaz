import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight, FileText } from 'lucide-react';
import type { NewsCategory, NewsItemDTO } from '@monitor-sefaz/contracts';
import { DOC_LABEL } from '../lib/labels.js';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABEL,
  filterNews,
  newsDateLabel,
  newsDay,
  featuredIndex,
  safeNewsLink,
} from '../lib/news.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import { useUrlFilter } from '../hooks/useUrlFilter.js';
import { opensInViewer, pdfSources } from '../lib/pdf.js';
import { PdfViewer } from './PdfViewer.js';

interface Props {
  items: NewsItemDTO[];
  /** Quantos itens mostrar antes de "Mostrar mais". */
  readonly pageSize?: number;
  /** Esconde o filtro por documento, na página que já é de um só. */
  readonly singleDocument?: boolean;
}

const chipStyle = (active: boolean) =>
  active
    ? { background: 'var(--text)', color: 'var(--surface)', borderColor: 'var(--text)' }
    : { background: 'var(--surface)', color: 'var(--text)', borderColor: 'var(--border)' };

/** Cor de cada tipo de publicação, nos selos. */
const CATEGORY_COLOR: Record<NewsCategory, string> = {
  'technical-note': 'var(--link)',
  'technical-report': 'var(--ok)',
  legislation: 'var(--contingency)',
  news: 'var(--slow)',
};

function CategoryChip({ category }: { category: NewsCategory }) {
  const color = CATEGORY_COLOR[category];
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{
        background: `color-mix(in srgb, ${color} 14%, var(--surface))`,
        color: `color-mix(in oklab, ${color} 55%, var(--text))`,
      }}
    >
      {NEWS_CATEGORY_LABEL[category].one}
    </span>
  );
}

/**
 * O link da publicação, ou só o conteúdo quando o link não é http(s). Um PDF
 * dos portais aponta para a leitura no navegador (nova aba) e, num clique
 * comum, abre o visualizador na própria página.
 */
function MaybeLink({
  href,
  pdf,
  onView,
  className,
  style,
  children,
}: {
  href: string | null;
  pdf: string | null;
  onView: () => void;
  className: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  if (!href) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <a
      href={pdf ?? href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      style={style}
      onClick={(event) => {
        if (pdf && opensInViewer(event)) {
          event.preventDefault();
          onView();
        }
      }}
    >
      {children}
    </a>
  );
}

/** A publicação mais recente do filtro, em destaque. */
function Featured({ item, onView }: { item: NewsItemDTO; onView: (item: NewsItemDTO) => void }) {
  const href = safeNewsLink(item.link);
  const pdf = pdfSources(item, href)[0] ?? null;
  return (
    <MaybeLink
      href={href}
      pdf={pdf}
      onView={() => onView(item)}
      className="flex flex-col gap-2.5 rounded-2xl p-6 transition-shadow hover:shadow-[var(--shadow-lift)]"
      style={{ background: 'linear-gradient(135deg, #1E1B4B, #0E1525)', color: '#fff' }}
    >
      <span className="flex flex-wrap gap-2">
        <span
          className="rounded-full px-2.5 py-0.5 text-xs font-bold"
          style={{ background: 'rgba(165,180,252,.2)', color: '#C7D2FE' }}
        >
          {NEWS_CATEGORY_LABEL[item.category].one}
        </span>
        <span
          className="rounded-full px-2.5 py-0.5 text-xs font-bold"
          style={{ background: 'rgba(255,255,255,.1)', color: '#E2E8F0' }}
        >
          Em destaque
        </span>
        {item.documents.map((d) => (
          <span
            key={d}
            className="rounded-full px-2.5 py-0.5 font-mono text-xs font-bold"
            style={{ background: 'rgba(255,255,255,.1)', color: '#E2E8F0' }}
          >
            {DOC_LABEL[d] ?? d}
          </span>
        ))}
      </span>
      <span className="font-display text-xl font-bold leading-snug sm:text-2xl">{item.title}</span>
      <span className="flex flex-wrap gap-x-2 text-[13px]" style={{ color: '#AEB6C6' }}>
        <span>{item.source}</span>
        <span aria-hidden="true">·</span>
        <span>{newsDateLabel(item)}</span>
        {pdf && (
          <>
            <span aria-hidden="true">·</span>
            <span
              className="inline-flex items-center gap-1 font-semibold"
              style={{ color: '#C7D2FE' }}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Ler o PDF
            </span>
          </>
        )}
      </span>
    </MaybeLink>
  );
}

function Row({ item, onView }: { item: NewsItemDTO; onView: (item: NewsItemDTO) => void }) {
  const href = safeNewsLink(item.link);
  const pdf = pdfSources(item, href)[0] ?? null;
  const { day, month } = newsDay(item);
  return (
    <li className="border-t first:border-t-0">
      <MaybeLink
        href={href}
        pdf={pdf}
        onView={() => onView(item)}
        className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-start gap-4 py-4 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:gap-[18px]"
        style={{ color: 'var(--text)' }}
      >
        <span
          className="flex flex-col items-center rounded-[10px] py-1.5"
          style={{ background: 'var(--surface-2)' }}
          title={newsDateLabel(item)}
        >
          <span className="font-mono text-lg font-bold leading-tight sm:text-xl">{day}</span>
          <span className="text-[11px] font-bold uppercase" style={{ color: 'var(--text-dim)' }}>
            {month}
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex flex-wrap gap-1.5">
            <CategoryChip category={item.category} />
            {item.documents.map((d) => (
              <span
                key={d}
                className="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold"
                style={{ background: 'var(--surface-2)', color: 'var(--text-dim)' }}
              >
                {DOC_LABEL[d] ?? d}
              </span>
            ))}
          </span>
          <span className="text-[15px] font-semibold leading-snug sm:text-base">{item.title}</span>
          {item.summary && (
            <span className="line-clamp-2 text-sm" style={{ color: 'var(--text-dim)' }}>
              {item.summary}
            </span>
          )}
          <span className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
            {item.source}
            {!item.publishedAt && <> · {newsDateLabel(item)}</>}
          </span>
        </span>
        {pdf ? (
          <span
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase"
            style={{ color: 'var(--link)' }}
          >
            <FileText className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="hidden sm:inline">PDF</span>
          </span>
        ) : href ? (
          <ArrowUpRight className="mt-1.5 h-[18px] w-[18px]" style={{ color: 'var(--text-dim)' }} />
        ) : (
          <span />
        )}
      </MaybeLink>
    </li>
  );
}

/**
 * Lista do feed de notícias, com filtro por categoria e por documento.
 * Prop-driven, como o card de Notas Técnicas: a página injeta o feed. Os
 * filtros só mostram as categorias e os documentos que aparecem no feed, e a
 * escolha fica no endereço (`?tipo=legislation&documento=CTe`).
 */
export function NewsList({ items, pageSize = 30, singleDocument = false }: Props) {
  const [shown, setShown] = useState(pageSize);
  const [viewing, setViewing] = useState<NewsItemDTO | null>(null);
  const viewingHref = viewing ? safeNewsLink(viewing.link) : null;
  const viewingPdf = viewing ? pdfSources(viewing, viewingHref) : [];

  const categories = useMemo(
    () => NEWS_CATEGORIES.filter((c) => items.some((i) => i.category === c)),
    [items]
  );
  const documents = useMemo(
    () => DOCUMENTS.filter((d) => items.some((i) => i.documents.includes(d))),
    [items]
  );
  const [category, setCategory] = useUrlFilter<NewsCategory | 'ALL'>('tipo', 'ALL', categories);
  // Na página de um documento só não há esse filtro na tela: o endereço não pode ligá-lo.
  const [document, setDocument] = useUrlFilter<string>(
    'documento',
    'ALL',
    singleDocument ? [] : documents
  );
  const filtered = useMemo(
    () => filterNews(items, { category, document }),
    [items, category, document]
  );

  const chooseCategory = (next: NewsCategory | 'ALL') => {
    setCategory(next);
    setShown(pageSize);
  };
  const chooseDocument = (next: string) => {
    setDocument(next);
    setShown(pageSize);
  };

  const count = (inCategory: NewsCategory | 'ALL', inDocument: string) =>
    filterNews(items, { category: inCategory, document: inDocument }).length;

  const chip = (key: string, label: string, n: number, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors"
      style={chipStyle(active)}
    >
      {label}
      <span className="font-mono text-[11px] opacity-70" aria-hidden="true">
        {n}
      </span>
    </button>
  );

  const page = filtered.slice(0, shown);
  const lead = featuredIndex(page);
  const first = page[lead];
  const rest = page.filter((_, i) => i !== lead);

  return (
    <div className="flex flex-col gap-4">
      {categories.length > 1 && (
        <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
          {chip('ALL', 'Tudo', count('ALL', document), category === 'ALL', () =>
            chooseCategory('ALL')
          )}
          {categories.map((c) =>
            chip(c, NEWS_CATEGORY_LABEL[c].many, count(c, document), category === c, () =>
              chooseCategory(c)
            )
          )}
        </div>
      )}
      {!singleDocument && documents.length > 1 && (
        <div role="group" aria-label="Filtrar por documento" className="flex flex-wrap gap-2">
          {chip('ALL', 'Todos os documentos', count(category, 'ALL'), document === 'ALL', () =>
            chooseDocument('ALL')
          )}
          {documents.map((d) =>
            chip(d, DOC_LABEL[d] ?? d, count(category, d), document === d, () => chooseDocument(d))
          )}
        </div>
      )}

      {!first ? (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Nenhuma publicação com esse filtro.
        </p>
      ) : (
        <>
          <Featured item={first} onView={setViewing} />
          {rest.length > 0 && (
            <ul
              className="flex flex-col rounded-2xl border px-5 sm:px-6"
              style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
            >
              {rest.map((item) => (
                <Row key={item.id} item={item} onView={setViewing} />
              ))}
            </ul>
          )}
        </>
      )}

      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + pageSize)}
          className="self-start rounded-full border px-4 py-2 text-[13px] font-semibold"
          style={{ background: 'var(--surface)', color: 'var(--text)' }}
        >
          Mostrar mais ({filtered.length - shown})
        </button>
      )}

      {viewing && viewingHref && viewingPdf.length > 0 && (
        <PdfViewer
          title={viewing.title}
          sources={viewingPdf}
          downloadUrl={viewingHref}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
