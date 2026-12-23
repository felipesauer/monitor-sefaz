import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, DOC_LABEL, isSlowdown, labelForEvent } from './labels.js';
import type { TextLimit } from './text.js';

/** Vários eventos que saem numa mensagem só. */
export interface EventGroup {
  /** Os eventos que a mensagem cobre. */
  readonly events: readonly NotificationEventDTO[];
  /** Evento de referência: dá o título, a cor e a hora da mensagem. */
  readonly event: NotificationEventDTO;
  /** Corpo da mensagem, uma linha por mudança. */
  readonly text: string;
}

interface Line {
  text: string;
  events: NotificationEventDTO[];
}

/** O que aconteceu com o serviço, nas palavras do aviso do navegador. */
function phrase(event: NotificationEventDTO): string | null {
  switch (event.type) {
    case 'SERVICE_DOWN':
      return isSlowdown(event) ? 'instável' : 'fora do ar';
    case 'SERVICE_RECOVERED':
      return 'voltou ao normal';
    case 'CONTINGENCY_ENTERED':
      return 'em contingência';
    case 'CONTINGENCY_EXITED':
      return 'saiu da contingência';
    default:
      return null;
  }
}

/**
 * Uma linha por documento e autorizador ("SVRS: NF-e fora do ar em AC, AL"); a UF
 * que tem autorizador próprio não repete a sigla. Evento sem serviço tem a linha dele.
 */
function toLines(events: readonly NotificationEventDTO[]): Line[] {
  const lines: Line[] = [];
  const services = new Map<string, { ufs: Set<string>; line: Line }>();
  for (const event of events) {
    const what = phrase(event);
    if (!what || !event.uf || !event.document) {
      lines.push({ text: describeEvent(event), events: [event] });
      continue;
    }
    const authorizer = event.payload?.authorizer;
    const shared = typeof authorizer === 'string' && authorizer !== event.uf;
    const doc = DOC_LABEL[event.document] ?? event.document;
    const key = `${shared ? `${authorizer}: ` : ''}${doc} ${what} em `;
    const known = services.get(key) ?? { ufs: new Set(), line: { text: '', events: [] } };
    if (!services.has(key)) {
      services.set(key, known);
      lines.push(known.line);
    }
    known.ufs.add(event.uf);
    known.line.events.push(event);
    known.line.text = key + [...known.ufs].join(', ');
  }
  return lines;
}

/** O primeiro evento; a fonte só fica quando é a mesma em todos. */
function reference(events: readonly NotificationEventDTO[]): NotificationEventDTO {
  const first = events[0]!;
  return events.every((e) => e.source === first.source) ? first : { ...first, source: undefined };
}

/**
 * Junta os eventos de uma rodada em poucas mensagens: uma por título (queda,
 * lentidão, volta, Nota Técnica...), dividida só quando passa do limite do canal.
 * Um evento sozinho sai com o texto de sempre. Uma linha maior que o limite fica
 * sozinha, e quem formata a mensagem a corta.
 */
export function groupEvents(
  events: readonly NotificationEventDTO[],
  limit: TextLimit
): EventGroup[] {
  const byTitle = new Map<string, NotificationEventDTO[]>();
  for (const event of events) {
    const { title } = labelForEvent(event);
    byTitle.set(title, [...(byTitle.get(title) ?? []), event]);
  }

  const groups: EventGroup[] = [];
  for (const same of byTitle.values()) {
    if (same.length === 1) {
      groups.push({ events: same, event: same[0]!, text: describeEvent(same[0]!) });
      continue;
    }
    let open: Line | null = null;
    const close = (): void => {
      if (open) groups.push({ ...open, event: reference(open.events) });
    };
    for (const line of toLines(same)) {
      const joined: string = open ? `${open.text}\n${line.text}` : line.text;
      if (open && limit.size(joined) <= limit.max) {
        open = { text: joined, events: [...open.events, ...line.events] };
      } else {
        close();
        open = line;
      }
    }
    close();
  }
  return groups;
}
