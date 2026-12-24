import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { labelForEvent, serviceChange } from './labels.js';
import { eventText } from './link.js';
import type { TextLimit } from './text.js';

/** Vários eventos que saem numa mensagem só. */
export interface EventGroup {
  /** Os eventos que a mensagem cobre. */
  readonly events: readonly NotificationEventDTO[];
  /** Evento de referência: dá o título, a cor e a hora da mensagem. */
  readonly event: NotificationEventDTO;
  /** Corpo da mensagem: uma linha por mudança, com o endereço da publicação na de baixo. */
  readonly text: string;
}

interface Line {
  text: string;
  events: NotificationEventDTO[];
}

/**
 * Uma linha por documento e autorizador ("SVRS: NF-e fora do ar em AC, AL"); a UF
 * que tem autorizador próprio não repete a sigla. Evento sem serviço tem a linha dele.
 */
function toLines(events: readonly NotificationEventDTO[]): Line[] {
  const lines: Line[] = [];
  const services = new Map<string, { ufs: Set<string>; line: Line }>();
  for (const event of events) {
    const change = serviceChange(event);
    if (!change) {
      lines.push({ text: eventText(event), events: [event] });
      continue;
    }
    const key = change.what;
    const known = services.get(key) ?? { ufs: new Set(), line: { text: '', events: [] } };
    if (!services.has(key)) {
      services.set(key, known);
      lines.push(known.line);
    }
    known.ufs.add(change.uf);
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
 * Junta os eventos em poucas mensagens: uma por título (queda, lentidão, volta, Nota
 * Técnica...) e por hora, porque a mensagem só diz uma e o aviso atrasado é de outra rodada.
 * Ela só é dividida quando passa do limite do canal.
 * Uma linha maior que o limite fica sozinha, e quem formata a mensagem a corta.
 */
export function groupEvents(
  events: readonly NotificationEventDTO[],
  limit: TextLimit
): EventGroup[] {
  const byTitleAndTime = new Map<string, NotificationEventDTO[]>();
  for (const event of events) {
    const key = `${labelForEvent(event).title}\n${event.occurredAt}`;
    byTitleAndTime.set(key, [...(byTitleAndTime.get(key) ?? []), event]);
  }

  const groups: EventGroup[] = [];
  for (const same of byTitleAndTime.values()) {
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
