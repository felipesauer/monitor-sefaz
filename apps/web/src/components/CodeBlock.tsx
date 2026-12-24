import { Check, Copy, X } from 'lucide-react';
import { COPY_FAILED, useCopy } from '../lib/useCopy.js';

/**
 * Um trecho de código para copiar: o texto em fonte mono, quebrado em várias
 * linhas quando é longo (sem rolagem lateral, que deixava o fim do texto
 * por baixo do botão), e um botão "Copiar" no canto. A cópia leva o texto
 * original, sem as quebras visuais. Sem a API da área de
 * transferência (página fora de HTTPS, navegador antigo), o botão não aparece.
 */
export function CodeBlock({ code, label }: { code: string; label: string }) {
  const { state, supported, copy } = useCopy();
  const Icon = { idle: Copy, copied: Check, failed: X }[state];
  const text = { idle: 'Copiar', copied: 'Copiado', failed: COPY_FAILED }[state];
  return (
    <div
      className="relative min-w-0 rounded-xl border"
      style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}
    >
      <pre
        aria-label={label}
        className="whitespace-pre-wrap px-4 py-3 pr-28 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere]"
        style={{ color: 'var(--text)' }}
      >
        <code>{code}</code>
      </pre>
      {supported && (
        <button
          type="button"
          onClick={() => copy(code)}
          className="absolute right-2 top-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors hover:brightness-95"
          style={{
            background: 'var(--surface)',
            color: 'var(--text)',
            borderColor: 'var(--border)',
          }}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <span aria-live="polite">{text}</span>
          <span className="sr-only">{label}</span>
        </button>
      )}
    </div>
  );
}
