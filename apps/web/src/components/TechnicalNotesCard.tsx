import { useMemo, useState } from 'react';
import { ChevronDown, FileText, ExternalLink } from 'lucide-react';
import type { TechnicalNoteDTO } from '@monitor-sefaz/contracts';
import { compareTechnicalNotes } from '@monitor-sefaz/contracts/lite';
import { DOC_LABEL } from '../lib/labels.js';

interface Props {
  notes: TechnicalNoteDTO[];
  /** Quantas notas mostrar colapsado antes de "ver todas". */
  readonly previewCount?: number;
}

/** Ordem dos documentos nos filtros, a mesma do painel. */
const DOC_ORDER = ['NFe', 'CTe', 'MDFe', 'BPe', 'NF3e', 'NFCom', 'DCe'];

/** A NFC-e não tem lista própria: as NTs dela saem na da NF-e. */
const NOTE_DOC_LABEL: Record<string, string> = { ...DOC_LABEL, NFe: 'NF-e / NFC-e' };

/** Notas salvas antes de dez/2026 não guardavam o documento: eram todas da NF-e. */
const docOf = (note: TechnicalNoteDTO): string => note.document ?? 'NFe';

/** `AAAA-MM-DD` → `DD/MM/AAAA`. */
function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

type DocFilter = 'ALL' | string;

/**
 * Seção colapsável com as Notas Técnicas dos portais, por documento. Prop-driven
 * (a página injeta os dados do hook) para ser trivial de testar. Não renderiza
 * nada quando não há notas — a seção só aparece quando há conteúdo.
 *
 * As notas vêm da mais recente para a mais antiga (pela data de publicação), e os
 * filtros por documento só aparecem quando há mais de um.
 */
export function TechnicalNotesCard({ notes, previewCount = 5 }: Props) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<DocFilter>('ALL');

  const sorted = useMemo(() => [...notes].sort(compareTechnicalNotes), [notes]);

  const counts = useMemo(() => {
    const byDoc = new Map<string, number>();
    for (const note of notes) byDoc.set(docOf(note), (byDoc.get(docOf(note)) ?? 0) + 1);
    return [...byDoc.entries()].sort(
      ([a], [b]) =>
        (DOC_ORDER.indexOf(a) + 1 || DOC_ORDER.length + 1) -
        (DOC_ORDER.indexOf(b) + 1 || DOC_ORDER.length + 1)
    );
  }, [notes]);

  if (notes.length === 0) {
    return null;
  }

  const filtered = filter === 'ALL' ? sorted : sorted.filter((n) => docOf(n) === filter);

  // Só é colapsável quando há mais notas que o preview. Caso contrário o header
  // é estático (sem botão/aria-expanded, que seriam enganosos sem nada a expandir).
  const collapsible = filtered.length > previewCount;
  const visible = collapsible && !open ? filtered.slice(0, previewCount) : filtered;
  const showDocBadge = filter === 'ALL' && counts.length > 1;

  const headerContent = (
    <>
      <span className="flex items-center gap-2 text-sm font-semibold">
        <FileText className="h-4 w-4" style={{ color: 'var(--link)' }} />
        Notas Técnicas ({notes.length})
      </span>
      {collapsible && (
        <ChevronDown
          className="h-4 w-4 transition-transform"
          style={{ transform: open ? 'rotate(180deg)' : 'none', color: 'var(--text-dim)' }}
        />
      )}
    </>
  );

  const chip = (value: DocFilter, label: string, count: number) => (
    <button
      key={value}
      type="button"
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      className="rounded-md px-3 py-1.5 text-xs font-semibold transition-colors"
      style={
        filter === value
          ? { background: 'var(--accent)', color: '#fff' }
          : { background: 'var(--surface-2)', color: 'var(--text-dim)' }
      }
    >
      {label} <span className="font-normal">{count}</span>
    </button>
  );

  return (
    <section
      className="rounded-xl border"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 p-4 text-left"
        >
          {headerContent}
        </button>
      ) : (
        <div className="flex w-full items-center justify-between gap-2 p-4">{headerContent}</div>
      )}

      {counts.length > 1 && (
        <div
          role="group"
          aria-label="Filtrar por documento"
          className="flex flex-wrap gap-1.5 border-t px-4 pt-3"
        >
          {chip('ALL', 'Todos', notes.length)}
          {counts.map(([doc, count]) => chip(doc, NOTE_DOC_LABEL[doc] ?? doc, count))}
        </div>
      )}

      <ul className={`flex flex-col gap-3 px-4 py-4 ${counts.length > 1 ? '' : 'border-t'}`}>
        {visible.map((note, i) => (
          <li
            key={`${docOf(note)}|${note.firstSeenAt}|${note.title}|${i}`}
            className="text-sm leading-relaxed"
          >
            <div className="flex flex-wrap items-baseline gap-x-2">
              {showDocBadge && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ background: 'var(--surface-2)', color: 'var(--text-dim)' }}
                >
                  {DOC_LABEL[docOf(note)] ?? docOf(note)}
                </span>
              )}
              {note.link ? (
                <a
                  href={note.link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--link)' }}
                >
                  {note.title}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : (
                <span>{note.title}</span>
              )}
            </div>
            {note.publishedAt && !/publicad|atualizad/i.test(note.title) && (
              <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
                Publicada em {formatDate(note.publishedAt)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
