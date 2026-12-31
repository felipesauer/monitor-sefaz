import type { NotificationEventDTO, NotificationEventType } from '@monitor-sefaz/contracts';
import { describeEvent } from './labels.js';

/** O texto que se toca para abrir o documento, nos canais em que o link tem texto. */
export const LINK_TEXT = 'Abrir a publicação';

const LINKED_TYPES: ReadonlySet<NotificationEventType> = new Set([
  'TECHNICAL_NOTE',
  'TECHNICAL_NOTE_REMINDER',
  'OFFICIAL_PUBLICATION',
  'MAINTENANCE_ANNOUNCED',
  'MAINTENANCE_CHANGED',
]);

/** Linha que é só um endereço, como o `eventText` a escreve. Um cortado (`…`) não passa. */
const LINK_LINE = /^https?:\/\/[\x21-\x7e]+$/;

/** O endereço da publicação, só `http` ou `https`, já codificado; `null` se não há. */
function linkOf(event: NotificationEventDTO): string | null {
  const link = event.payload?.link;
  if (!LINKED_TYPES.has(event.type) || typeof link !== 'string') return null;
  try {
    const { protocol, href } = new URL(link);
    return /^https?:$/.test(protocol) ? href : null;
  } catch {
    return null;
  }
}

/** O texto de um evento: a descrição e, na linha de baixo, o endereço da publicação. */
export function eventText(event: NotificationEventDTO): string {
  const link = linkOf(event);
  return link ? `${describeEvent(event)}\n${link}` : describeEvent(event);
}

/** Os endereços que o texto de uma mensagem leva. */
export function linksIn(text: string): string[] {
  return text.split('\n').filter((line) => LINK_LINE.test(line));
}

/** Passa o texto para a marcação do canal: a linha de endereço por `link`, o resto por `escape`. */
export function renderText(
  text: string,
  link: (url: string) => string,
  escape: (line: string) => string = (line) => line
): string {
  return text
    .split('\n')
    .map((line) => (LINK_LINE.test(line) ? link(line) : escape(line)))
    .join('\n');
}

/**
 * O texto vem dos portais: um título com `[texto](url)` viraria um link nosso para onde ele
 * quisesse. O espaço no meio desfaz a marcação e o texto continua legível.
 */
export function plainMarkdown(line: string): string {
  return line.replace(/\](?=[([])/g, '] ');
}

/** O mesmo para o `<url|texto>` do Google Chat, que não tem escape para o `<`. */
export function plainAngle(line: string): string {
  return line.replace(/<(?=[^<>]*\|)/g, '‹');
}

/** `[texto](url)`, do Discord e do Teams. Um parêntese na URL fecharia o link antes da hora. */
export function markdownLink(url: string): string {
  return `[${LINK_TEXT}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
}

/** `<url|texto>`, do Slack e do Google Chat. A barra da marcação não pode vir da URL. */
export function angleLink(url: string): string {
  return `<${url.replace(/\|/g, '%7C')}|${LINK_TEXT}>`;
}
