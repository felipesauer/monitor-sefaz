import { useEffect, useId, useRef, useState } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import { useModalDialog } from '../hooks/useModalDialog.js';

interface Props {
  title: string;
  /** O PDF pelo Worker, para abrir na página. */
  viewUrl: string;
  /** O link original no portal, que baixa o arquivo. */
  downloadUrl: string;
  onClose: () => void;
}

type Load = { kind: 'loading' } | { kind: 'ready'; src: string } | { kind: 'error' };

/**
 * Visualizador de PDF das publicações: lê o arquivo pelo Worker e mostra no
 * leitor de PDF do próprio navegador, com Baixar (direto do portal) e Abrir em
 * nova aba à parte. Se o arquivo não vier, diz isso e deixa os dois botões.
 */
export function PdfViewer({ title, viewUrl, downloadUrl, onClose }: Props) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useModalDialog(panelRef, closeRef, onClose);

  useEffect(() => {
    let objectUrl: string | null = null;
    let alive = true;
    const controller = new AbortController();
    fetch(viewUrl, { signal: controller.signal })
      .then(async (res) => {
        const type = res.headers.get('Content-Type') ?? '';
        if (!res.ok || !type.includes('pdf')) throw new Error(String(res.status));
        const blob = await res.blob();
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setLoad({ kind: 'ready', src: objectUrl });
      })
      .catch(() => {
        if (alive) setLoad({ kind: 'error' });
      });
    return () => {
      alive = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [viewUrl]);

  const button =
    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold hover:opacity-80';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl outline-none"
        style={{ background: 'var(--surface)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
          <h2
            id={titleId}
            className="min-w-0 flex-1 basis-full text-sm font-bold leading-snug sm:basis-0 sm:text-base"
          >
            {title}
          </h2>
          <a href={downloadUrl} className={button} rel="noopener noreferrer">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Baixar PDF
          </a>
          <a href={viewUrl} target="_blank" rel="noopener noreferrer" className={button}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Abrir em nova aba
          </a>
          <button
            ref={closeRef}
            type="button"
            className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border hover:opacity-80 sm:ml-0"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="relative min-h-0 flex-1" style={{ background: 'var(--surface-2)' }}>
          {load.kind === 'ready' ? (
            <iframe title={title} src={load.src} className="h-full w-full border-0" />
          ) : load.kind === 'loading' ? (
            <div
              className="flex h-full flex-col items-center gap-3 p-6 motion-safe:animate-pulse"
              role="status"
            >
              <span className="sr-only">Abrindo o PDF…</span>
              <div
                className="h-full w-full max-w-2xl rounded-lg"
                style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
              />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="font-semibold">Não deu para abrir este PDF aqui.</p>
              <p className="max-w-md text-sm" style={{ color: 'var(--text-dim)' }}>
                O portal não entregou o arquivo agora. Use Baixar PDF para pegar direto da fonte.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
