/**
 * Link sem o que muda de uma visita para outra: o `AspxAutoDetectCookieSupport`
 * que os portais da Receita penduram na URL, e a barra final.
 */
export function normalizeLink(link: string): string {
  try {
    const url = new URL(link);
    url.searchParams.delete('AspxAutoDetectCookieSupport');
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    return url.toString().replace(/\/$/, '');
  } catch {
    return link.trim();
  }
}
