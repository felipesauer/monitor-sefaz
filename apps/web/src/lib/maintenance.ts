import type { MaintenanceFileDTO, PlannedOutageDTO } from '@monitor-sefaz/contracts';
import {
  SVRS_WINDOW,
  brasiliaDay,
  freshWindow,
  isWindowClear,
  nextSvrsWindow,
  outageSpan,
  upcomingOutages,
} from '@monitor-sefaz/contracts/lite';
import { TIME_ZONE } from './time.js';

/**
 * A manutenção do SVRS na tela: a janela semanal que ele publica no portal (domingos,
 * das 7h às 9h de Brasília), o que o quadro do portal diz do próximo domingo e as
 * paradas anunciadas nos avisos. As contas ficam em `@monitor-sefaz/contracts`, as
 * mesmas que a coleta usa no calendário.
 */

/** "das 7h às 9h": a janela semanal. */
export const WINDOW_HOURS = `das ${SVRS_WINDOW.startHour}h às ${SVRS_WINDOW.endHour}h`;

export interface SundayWindow {
  /** Início da janela de hoje, se ainda não acabou, ou da do próximo domingo (ms). */
  readonly start: number;
  /** O relógio está dentro da janela. */
  readonly now: boolean;
  /**
   * `clear`: o portal disse há pouco que não há manutenção nesse domingo. `notice`: ele
   * diz outra coisa, em `text`. `usual`: sem leitura recente, vale a janela de sempre.
   */
  readonly status: 'clear' | 'notice' | 'usual';
  readonly text: string | null;
  /** Quando o quadro do portal foi lido (ms); `null` sem leitura recente. */
  readonly readAt: number | null;
}

/** O que dizer da janela de domingo agora. */
export function sundayWindow(
  file: MaintenanceFileDTO | null | undefined,
  now: number
): SundayWindow {
  const { sunday, start, end } = nextSvrsWindow(now);
  const window = freshWindow(file, sunday, now);
  const base = { start, now: now >= start && now < end };
  if (window && isWindowClear(file, sunday, now)) {
    return { ...base, status: 'clear', text: null, readAt: Date.parse(window.readAt) };
  }
  if (window?.status === 'notice') {
    return { ...base, status: 'notice', text: window.text, readAt: Date.parse(window.readAt) };
  }
  return { ...base, status: 'usual', text: null, readAt: null };
}

export interface AnnouncedOutage {
  readonly outage: PlannedOutageDTO;
  /** O relógio está no horário anunciado (só quando o aviso diz o começo e o fim). */
  readonly now: boolean;
}

/** As paradas anunciadas que ainda não acabaram, de um documento ou de todos. */
export function announcedOutages(
  file: MaintenanceFileDTO | null | undefined,
  now: number,
  document?: string
): AnnouncedOutage[] {
  return upcomingOutages(file?.outages ?? [], now)
    .filter((outage) => !document || (outage.documents as string[]).includes(document))
    .map((outage) => ({
      outage,
      now: outage.start !== null && outage.end !== null && outageSpan(outage).start <= now,
    }));
}

const hourFmt = new Intl.DateTimeFormat('pt-BR', {
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
});
const dayFmt = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: TIME_ZONE,
});
const shortDayFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: TIME_ZONE,
});

/** "7h", "7h30", no horário de Brasília. */
function formatHour(ms: number): string {
  const [hour, minute] = hourFmt.format(ms).split(':');
  return `${Number(hour)}h${minute === '00' ? '' : minute}`;
}

/** "domingo, 27/12/2026, das 7h às 9h": quando é a parada, com o que o aviso diz. */
export function outageWhen(outage: PlannedOutageDTO): string {
  const { start, end } = outageSpan(outage);
  const day = dayFmt.format(start);
  if (outage.start === null) return `${day}, sem horário claro no aviso`;
  if (outage.end === null) return `${day}, a partir das ${formatHour(start)}`;
  const until =
    brasiliaDay(end) === brasiliaDay(start)
      ? formatHour(end)
      : `${formatHour(end)} de ${shortDayFmt.format(end)}`;
  return `${day}, das ${formatHour(start)} às ${until}`;
}
