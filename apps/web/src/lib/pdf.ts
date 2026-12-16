import { isPortalFileLink } from '@monitor-sefaz/contracts';

/**
 * Endereço para ler o PDF de uma publicação no navegador: a rota `/pdf` do
 * Worker, que repassa o arquivo do portal para abrir em vez de baixar. Só para
 * os arquivos dos portais oficiais e só com o Worker configurado; nos outros
 * casos, `null` (o link segue direto para a fonte).
 */
export function pdfViewUrl(
  link: string | null,
  apiBase: string | undefined = import.meta.env.VITE_API_BASE_URL as string | undefined
): string | null {
  const base = apiBase?.trim().replace(/\/$/, '');
  if (!base || !link || !isPortalFileLink(link)) return null;
  return `${base}/pdf?url=${encodeURIComponent(link)}`;
}

/**
 * Se o clique pode abrir o visualizador na própria página. Ctrl, Cmd, Shift ou
 * o botão do meio seguem para a nova aba, como o navegador faria; em tela de
 * toque o PDF abre na aba do navegador, que mostra todas as páginas melhor que
 * um quadro dentro do site.
 */
export function opensInViewer(event: {
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
    return false;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return !window.matchMedia('(pointer: coarse)').matches;
}
