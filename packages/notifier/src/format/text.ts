/** Quanto texto cabe numa mensagem de um canal, e como o canal conta. */
export interface TextLimit {
  readonly max: number;
  readonly size: (text: string) => number;
}

const encoder = new TextEncoder();

/** Tamanho em bytes, para os canais que limitam o corpo e não os caracteres. */
export const utf8Bytes = (text: string): number => encoder.encode(text).length;

/** Tamanho em caracteres. */
export const characters = (text: string): number => text.length;

/** Os três caracteres que o HTML do Telegram e o texto do Slack exigem escapar. */
export function escapeMarkup(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Corta o texto que passa do limite, com reticências, sem partir um caractere. */
export function fitText(text: string, limit: TextLimit): string {
  if (limit.size(text) <= limit.max) return text;
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (limit.size(`${chars.slice(0, middle).join('')}…`) <= limit.max) low = middle;
    else high = middle - 1;
  }
  return `${chars.slice(0, low).join('')}…`;
}
