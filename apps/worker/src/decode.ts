/**
 * `decodeURIComponent` que não lança: escape quebrado (`%E0%A4%A`, `100%`)
 * devolve `null`, e quem chama decide o que responder.
 */
export function safeDecode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}
