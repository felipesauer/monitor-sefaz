import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';

/**
 * Copia o endereço da página (ou o de `href`, resolvido a partir dela). Sem a API da área de transferência (página fora
 * de HTTPS, navegador antigo), o botão não aparece depois de carregar.
 */
export function CopyLinkButton({ label = 'Copiar link', href }: { label?: string; href?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    void navigator.clipboard
      ?.writeText(
        href
          ? new URL(href, window.location.href).href
          : (window.location.href.split('#')[0] ?? window.location.href)
      )
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      });
  };

  const Icon = copied ? Check : Link2;
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-95"
      style={{ background: 'var(--surface)', color: 'var(--text)', borderColor: 'var(--border)' }}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span aria-live="polite">{copied ? 'Link copiado' : label}</span>
    </button>
  );
}
