import { Component, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { loadFully } from '../lib/navigation.js';

/** O aviso de que a página não abriu, com a saída que resolve: recarregar. */
export function PageFailure() {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5 px-4 py-3 text-sm"
      style={{ background: 'color-mix(in srgb, var(--down) 12%, var(--surface))' }}
    >
      <p>
        Não foi possível abrir esta página. A falha é do monitor: não quer dizer que a SEFAZ esteja
        fora do ar.
      </p>
      <button
        type="button"
        onClick={loadFully}
        className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
        style={{ background: 'var(--surface)', color: 'var(--text)' }}
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Recarregar
      </button>
    </div>
  );
}

/** Um erro de desenho vira o aviso, em vez de uma tela em branco. Outra página tenta de novo. */
export class PageBoundary extends Component<
  { pageKey: string; children: ReactNode },
  { failed: boolean }
> {
  public override state = { failed: false };

  public static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  public override componentDidUpdate({ pageKey }: { pageKey: string }): void {
    if (this.state.failed && pageKey !== this.props.pageKey) this.setState({ failed: false });
  }

  public override render(): ReactNode {
    return this.state.failed ? <PageFailure /> : this.props.children;
  }
}
