import { Check, Link2, X } from 'lucide-react';
import { COPY_FAILED, useCopy } from '../lib/useCopy.js';

/**
 * Copia o endereço da página (ou o de `href`, resolvido a partir dela). Sem a API da área de transferência (página fora
 * de HTTPS, navegador antigo), o botão não aparece depois de carregar.
 */
export function CopyLinkButton({ label = 'Copiar link', href }: { label?: string; href?: string }) {
  const { state, supported, copy } = useCopy();
  if (supported === false) return null;

  const address = () =>
    href
      ? new URL(href, window.location.href).href
      : (window.location.href.split('#')[0] ?? window.location.href);
  const Icon = { idle: Link2, copied: Check, failed: X }[state];
  const text = { idle: label, copied: 'Link copiado', failed: COPY_FAILED }[state];
  return (
    <button
      type="button"
      onClick={() => copy(address())}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-95"
      style={{ background: 'var(--surface)', color: 'var(--text)', borderColor: 'var(--border)' }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span aria-live="polite">{text}</span>
    </button>
  );
}
