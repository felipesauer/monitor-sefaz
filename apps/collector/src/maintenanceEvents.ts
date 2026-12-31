import { DocumentType } from '@monitor-sefaz/catalog';
import {
  upcomingOutages,
  type NotificationEventDTO,
  type PlannedOutageDTO,
} from '@monitor-sefaz/contracts';
import { burstPayload } from './burst.js';
import { allOutages, titleKey, type MaintenanceState } from './maintenance.js';

/**
 * Os avisos das paradas que o SVRS anuncia: o que mudou na agenda entre a leitura
 * anterior do portal e esta. Só contas; quem lê o portal e entrega os avisos é o
 * `collect-maintenance.ts`.
 */

/**
 * Mais avisos que isto de uma vez viram um só, resumido, como nas publicações: um portal
 * que mudou de formato faria tudo parecer novo (ou cancelado).
 */
export const MAX_OUTAGE_EVENTS_PER_READ = 8;

export interface MaintenanceEvents {
  readonly events: NotificationEventDTO[];
  /** A primeira leitura: guarda a agenda e não avisa nada. */
  readonly seeded: boolean;
}

type Change = 'rescheduled' | 'cancelled';

interface Found {
  readonly outage: PlannedOutageDTO;
  readonly change?: Change;
  readonly previous?: PlannedOutageDTO;
}

/**
 * O aviso de onde a parada saiu. O `id` não serve: o mesmo aviso tem números diferentes
 * nas páginas de cada documento, e o que fica depende de quais páginas foram lidas.
 */
const noticeKey = (outage: PlannedOutageDTO): string =>
  [titleKey(outage.title), outage.publishedAt].join('|');

function byNotice(outages: readonly PlannedOutageDTO[]): Map<string, PlannedOutageDTO[]> {
  const map = new Map<string, PlannedOutageDTO[]>();
  for (const outage of outages) {
    const key = noticeKey(outage);
    map.set(key, [...(map.get(key) ?? []), outage]);
  }
  return map;
}

const sameTime = (a: PlannedOutageDTO, b: PlannedOutageDTO): boolean =>
  a.date === b.date && a.start === b.start && a.end === b.end;

/**
 * Compara as paradas de um aviso antes e agora. A do mesmo dia com outro horário mudou de
 * horário; se sobra uma só de cada lado, ela mudou de dia. O resto é parada nova ou
 * parada que saiu da agenda.
 */
function compareNotice(
  before: readonly PlannedOutageDTO[],
  now: readonly PlannedOutageDTO[]
): Found[] {
  const found: Found[] = [];
  const left = [...before];
  const fresh: PlannedOutageDTO[] = [];
  const take = (match: (o: PlannedOutageDTO) => boolean): PlannedOutageDTO | undefined => {
    const index = left.findIndex(match);
    return index < 0 ? undefined : left.splice(index, 1)[0];
  };
  // Primeiro as que seguem iguais: senão uma parada nova no mesmo dia tomaria o par de
  // uma que não mudou, e as duas pareceriam remarcadas.
  const changed = now.filter((outage) => !take((o) => sameTime(o, outage)));
  for (const outage of changed) {
    const previous = take((o) => o.date === outage.date);
    if (previous) found.push({ outage, change: 'rescheduled', previous });
    else fresh.push(outage);
  }
  if (left.length === 1 && fresh.length === 1) {
    return [...found, { outage: fresh[0]!, change: 'rescheduled', previous: left[0]! }];
  }
  return [
    ...found,
    ...fresh.map((outage) => ({ outage })),
    ...left.map((outage) => ({ outage, change: 'cancelled' as const })),
  ];
}

const schedule = ({ date, start, end }: PlannedOutageDTO) => ({ date, start, end });

function outagePayload({ outage, change, previous }: Found): Record<string, unknown> {
  return {
    outageId: outage.id,
    title: outage.title,
    link: outage.link,
    agency: outage.agency,
    documents: outage.documents,
    ...schedule(outage),
    ...(change ? { change } : {}),
    ...(previous ? { previous: schedule(previous) } : {}),
  };
}

/** Um aviso por parada ou, passando do limite, um só com a contagem e os primeiros títulos. */
function toEvents(
  type: 'MAINTENANCE_ANNOUNCED' | 'MAINTENANCE_CHANGED',
  found: readonly Found[],
  noun: string,
  occurredAt: string
): NotificationEventDTO[] {
  if (found.length <= MAX_OUTAGE_EVENTS_PER_READ) {
    return found.map((f) => ({ type, occurredAt, payload: outagePayload(f) }));
  }
  const outages = found.map((f) => f.outage);
  const documents = new Set(outages.flatMap((o) => o.documents));
  return [
    {
      type,
      occurredAt,
      payload: {
        ...burstPayload(outages, noun),
        documents: Object.values(DocumentType).filter((doc) => documents.has(doc)),
      },
    },
  ];
}

/**
 * Os avisos do que mudou na agenda de paradas entre `before` e `after`: parada nova
 * (MAINTENANCE_ANNOUNCED), parada que mudou de dia ou horário ou saiu da agenda antes de
 * acontecer (MAINTENANCE_CHANGED). Função pura.
 *
 * Sem leitura anterior, só guarda: senão a agenda inteira viraria uma rajada de avisos. O
 * mesmo vale para a página de um documento lida pela primeira vez. Parada que já acabou
 * não conta, nem para avisar nem para dizer que saiu da agenda.
 */
export function maintenanceEvents(
  before: MaintenanceState,
  after: MaintenanceState,
  now: number
): MaintenanceEvents {
  const known = new Set(Object.keys(before.pages));
  if (known.size === 0) return { events: [], seeded: true };
  const pages = Object.fromEntries(Object.entries(after.pages).filter(([doc]) => known.has(doc)));
  const previous = byNotice(upcomingOutages(allOutages(before.pages), now));
  const current = byNotice(upcomingOutages(allOutages(pages), now));

  const found = [...new Set([...current.keys(), ...previous.keys()])].flatMap((key) =>
    compareNotice(previous.get(key) ?? [], current.get(key) ?? [])
  );
  const occurredAt = new Date(now).toISOString();
  return {
    events: [
      ...toEvents(
        'MAINTENANCE_ANNOUNCED',
        found.filter((f) => !f.change),
        'paradas novas',
        occurredAt
      ),
      ...toEvents(
        'MAINTENANCE_CHANGED',
        found.filter((f) => f.change),
        'mudanças em paradas',
        occurredAt
      ),
    ],
    seeded: false,
  };
}
