import { DOC_LABEL as CATALOG_DOC_LABEL } from '@monitor-sefaz/catalog';
import {
  AGENDA_KIND_LABEL,
  brasiliaDay,
  countsAsIncident,
  type NotificationEventDTO,
  type NotificationEventType,
} from '@monitor-sefaz/contracts';
import type { DigestProblem } from '../digest.js';

/** Aparência de um tipo de evento, compartilhada pelos formatters de canal. */
export interface EventLabel {
  /** Emoji + texto curto para o título da mensagem. */
  readonly title: string;
  /** Cor em RGB inteiro (Discord usa `color`; Slack, hex derivado). */
  readonly color: number;
}

const LABELS: Record<NotificationEventType, EventLabel> = {
  SERVICE_DOWN: { title: '🔴 Serviço fora do ar', color: 0xe4_3f_52 },
  SERVICE_RECOVERED: { title: '🟢 Serviço normalizado', color: 0x2e_ca_8b },
  CONTINGENCY_ENTERED: { title: '🟠 Entrou em contingência', color: 0xf1_74_25 },
  CONTINGENCY_EXITED: { title: '🟢 Saiu da contingência', color: 0x2e_ca_8b },
  TECHNICAL_NOTE: { title: '📄 Nova Nota Técnica', color: 0x00_99_ff },
  TECHNICAL_NOTE_REMINDER: { title: '⏰ Lembrete de Nota Técnica', color: 0x00_99_ff },
  OFFICIAL_PUBLICATION: { title: '📰 Nova publicação oficial', color: 0x00_99_ff },
  SOURCE_DEGRADED: { title: '⚠️ Fonte oficial com falha', color: 0xf1_74_25 },
  SOURCE_RECOVERED: { title: '🟢 Fonte oficial normalizada', color: 0x2e_ca_8b },
  DAILY_DIGEST: { title: '📊 Resumo diário', color: 0x00_99_ff },
  COLLECTION_STALE: { title: '⏸️ Coleta parada', color: 0xf1_74_25 },
  COLLECTION_RECOVERED: { title: '🟢 Coleta normalizada', color: 0x2e_ca_8b },
  BRAZIL_PROBE_STALE: { title: '📡 Medida de São Paulo parada', color: 0xf1_74_25 },
  BRAZIL_PROBE_RECOVERED: { title: '🟢 Medida de São Paulo normalizada', color: 0x2e_ca_8b },
  NFSE_DOWN: { title: '🔴 NFS-e Nacional fora do ar', color: 0xe4_3f_52 },
  NFSE_RECOVERED: { title: '🟢 NFS-e Nacional normalizada', color: 0x2e_ca_8b },
  MAINTENANCE_ANNOUNCED: { title: '🛠️ Parada anunciada pelo SVRS', color: 0xf5_c5_18 },
  MAINTENANCE_CHANGED: { title: '🔁 Parada do SVRS mudou', color: 0xf5_c5_18 },
};

/** SERVICE_DOWN de um serviço que responde, mas lento: não é queda. */
const UNSTABLE: EventLabel = { title: '🟡 Serviço instável', color: 0xf5_c5_18 };

/** CONTINGENCY_EXITED de um serviço que não voltou: saiu da contingência já com problema. */
const EXITED_WITH_PROBLEM: EventLabel = {
  title: '🟠 Saiu da contingência sem voltar ao normal',
  color: 0xf1_74_25,
};

/** SERVICE_RECOVERED de quem voltou pela contingência: a via normal segue fora do ar. */
const BACK_VIA_CONTINGENCY: EventLabel = {
  title: '🟠 Voltou a autorizar, pela contingência',
  color: 0xf1_74_25,
};

/** MAINTENANCE_CHANGED de uma parada que passou para outro dia ou horário. */
const RESCHEDULED: EventLabel = { title: '🔁 Parada do SVRS mudou de horário', color: 0xf5_c5_18 };

/** MAINTENANCE_CHANGED de uma parada que saiu da agenda do portal. */
const CANCELLED: EventLabel = { title: '❌ Parada do SVRS cancelada', color: 0x00_99_ff };

/** Hora de Brasília, "14:05", para os eventos da NFS-e. Vazio se a data não vale. */
function hourInBrasilia(iso: unknown): string {
  if (typeof iso !== 'string') return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(at);
}

/**
 * "40 min", "26 h 15 min", "3 dias", "3 dias e 30 min". Até 2 dias, em horas: "26 h" situa
 * melhor que "1 dia e 2 h".
 */
function durationText(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  const days = minutes < 48 * 60 ? 0 : Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes - days * 24 * 60) / 60);
  const rest = minutes % 60;
  const time = [hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
  if (!days) return time || '0 min';
  return `${days} dias${time ? ` e ${time}` : ''}`;
}

/** A sigla do catalog. O evento traz o documento como texto, que pode não estar nela. */
export const DOC_LABEL: Readonly<Record<string, string>> = CATALOG_DOC_LABEL;

/** Nome de cada categoria de publicação, como o portal as chama. */
const PUBLICATION_LABEL: Record<string, string> = {
  legislation: 'Ajuste SINIEF',
  'technical-report': 'Informe Técnico',
};

/** "11/01/2027" de "2027-01-11"; o que não for um dia fica como veio. */
function dayLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
}

/**
 * O lembrete de uma data de Nota Técnica: "NF-e e NFC-e, NT 2025.002 v1.10 entra em produção
 * em 11/01/2027 (daqui a 7 dias)". Com um aviso do portal que mexe nas datas da NT, uma linha
 * a mais diz isso, porque a data da tabela pode não valer mais.
 */
function reminderText(p: Record<string, unknown>): string {
  const name = typeof p.name === 'string' && p.name ? p.name : 'Nota Técnica';
  const version = typeof p.version === 'string' && p.version ? ` v${p.version}` : '';
  const kind = AGENDA_KIND_LABEL[p.kind === 'homologation' ? 'homologation' : 'production'];
  const date =
    typeof p.date === 'string' ? ` ${p.until === true ? 'até' : 'em'} ${dayLabel(p.date)}` : '';
  const days = typeof p.daysBefore === 'number' ? p.daysBefore : null;
  const left = days === null ? '' : days === 1 ? ' (amanhã)' : ` (daqui a ${days} dias)`;
  const lines = [`${name}${version} entra em ${kind.toLowerCase()}${date}${left}`];
  const notice = p.notice;
  if (notice !== null && typeof notice === 'object') {
    const { title, publishedAt } = notice as Record<string, unknown>;
    const when = typeof publishedAt === 'string' ? ` de ${dayLabel(publishedAt)}` : '';
    const what = typeof title === 'string' && title ? `: ${title}` : '';
    lines.push(`Atenção: um aviso do portal${when} mexe nas datas desta NT${what}`);
  }
  return lines.join('\n');
}

export function labelFor(type: NotificationEventType): EventLabel {
  return LABELS[type];
}

/** O evento é lentidão, e não queda? Os dois vêm como `SERVICE_DOWN`. */
export function isSlowdown(event: NotificationEventDTO): boolean {
  return event.type === 'SERVICE_DOWN' && event.currentState === 'SLOWDOWN';
}

/** Saiu da contingência e está fora do ar ou lento? Não é boa notícia. */
export function exitedWithProblem(event: NotificationEventDTO): boolean {
  return (
    event.type === 'CONTINGENCY_EXITED' &&
    event.currentState !== undefined &&
    countsAsIncident(event.currentState)
  );
}

/** Voltou a autorizar só pela contingência? Quem emite pela via normal ainda não consegue. */
export function backViaContingency(event: NotificationEventDTO): boolean {
  return event.type === 'SERVICE_RECOVERED' && event.currentState === 'CONTINGENCY';
}

/** A parada anunciada saiu da agenda do portal antes de acontecer? */
export function maintenanceCancelled(event: NotificationEventDTO): boolean {
  return event.type === 'MAINTENANCE_CHANGED' && event.payload?.change === 'cancelled';
}

/** Aparência de um evento: a do tipo, com a lentidão separada da queda. */
export function labelForEvent(event: NotificationEventDTO): EventLabel {
  if (exitedWithProblem(event)) return EXITED_WITH_PROBLEM;
  if (backViaContingency(event)) return BACK_VIA_CONTINGENCY;
  if (maintenanceCancelled(event)) return CANCELLED;
  if (event.type === 'MAINTENANCE_CHANGED' && event.payload?.change === 'rescheduled') {
    return RESCHEDULED;
  }
  return isSlowdown(event) ? UNSTABLE : labelFor(event.type);
}

/** O que aconteceu com o serviço, nas palavras do aviso do navegador. */
function phrase(event: NotificationEventDTO): string | null {
  switch (event.type) {
    case 'SERVICE_DOWN':
      return isSlowdown(event) ? 'instável' : 'fora do ar';
    case 'SERVICE_RECOVERED':
      return backViaContingency(event)
        ? 'voltou a autorizar pela contingência'
        : 'voltou ao normal';
    case 'CONTINGENCY_ENTERED':
      return 'em contingência';
    case 'CONTINGENCY_EXITED': {
      if (!exitedWithProblem(event)) return 'saiu da contingência';
      const now = event.currentState === 'SLOWDOWN' ? 'instável' : 'fora do ar';
      return `saiu da contingência e está ${now}`;
    }
    default:
      return null;
  }
}

/**
 * A mudança de um serviço, em português: `what` é "SVRS: NF-e fora do ar em ", a que se
 * somam as UFs. A UF que tem autorizador próprio não repete a sigla. `null` para evento
 * que não é de um serviço.
 */
export function serviceChange(event: NotificationEventDTO): { what: string; uf: string } | null {
  const [idDocument, idUf] = event.serviceId?.split(':') ?? [];
  const document = event.document ?? idDocument;
  const uf = event.uf ?? idUf;
  const change = phrase(event);
  if (!change || !document || !uf) return null;
  const authorizer = event.payload?.authorizer;
  const shared = typeof authorizer === 'string' && authorizer !== uf;
  const doc = DOC_LABEL[document] ?? document;
  return { what: `${shared ? `${authorizer}: ` : ''}${doc} ${change} em `, uf };
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "domingo, 10/01/2027", de um dia `AAAA-MM-DD`. `null` se não for um dia. */
function dayText(day: unknown): string | null {
  const match = typeof day === 'string' ? DAY.exec(day) : null;
  if (!match) return null;
  const [, year, month, date] = match;
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(
    Date.UTC(Number(year), Number(month) - 1, Number(date))
  );
  return `${weekday}, ${date}/${month}/${year}`;
}

/**
 * Quando é uma parada: "domingo, 10/01/2027, das 22:00 às 02:00 do dia 11/01 (horário de
 * Brasília)". Sem horário no aviso, só o dia. `null` sem um dia que valha. `zone` diz se o
 * fuso vai no fim: quem cita dois horários o escreve uma vez só.
 */
function outageWhen(schedule: unknown, zone = true): string | null {
  if (typeof schedule !== 'object' || schedule === null) return null;
  const { date, start, end } = schedule as Record<string, unknown>;
  const day = dayText(date);
  if (!day) return null;
  const from = hourInBrasilia(start);
  if (!from) return `${day}, sem horário no aviso`;
  const brasilia = zone ? ' (horário de Brasília)' : '';
  const to = hourInBrasilia(end);
  if (!to) return `${day}, a partir das ${from}${brasilia}`;
  // O fim cai em outro dia quando a parada vira a meia-noite.
  const endDay = brasiliaDay(Date.parse(end as string));
  const next = endDay === date ? '' : ` do dia ${endDay.slice(8, 10)}/${endDay.slice(5, 7)}`;
  return `${day}, das ${from} às ${to}${next}${brasilia}`;
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** As siglas dos documentos de `payload.documents`. */
function documentLabels(documents: unknown): string[] {
  return Array.isArray(documents)
    ? documents.filter((d): d is string => typeof d === 'string').map((d) => DOC_LABEL[d] ?? d)
    : [];
}

/**
 * Uma parada do SVRS: os documentos, quando é e o título do aviso. Na mudança de horário
 * vem o horário novo e o antigo; no cancelamento, o que a parada tinha. O resumo de várias
 * (sem data) fica só com o título.
 */
function describeMaintenance(event: NotificationEventDTO): string {
  const p = event.payload ?? {};
  const title = typeof p.title === 'string' ? p.title : 'Aviso do SVRS';
  const docs = documentLabels(p.documents);
  const prefix = docs.length > 0 ? `[${docs.join(', ')}] ` : '';
  const when = outageWhen(p);
  if (!when) return prefix + title;
  if (maintenanceCancelled(event)) {
    return `${prefix}A parada de ${when} saiu da agenda do portal: ${title}`;
  }
  const before = event.type === 'MAINTENANCE_CHANGED' ? outageWhen(p.previous, false) : null;
  if (before) return `${prefix}Passou para ${when}; era ${before}: ${title}`;
  return `${prefix}${capitalize(when)}: ${title}`;
}

/** Quantas linhas de serviços com problema o resumo diário traz. */
const MAX_DIGEST_PROBLEMS = 8;

/**
 * Os serviços com problema do resumo diário, uma linha por documento e autorizador, como nos
 * avisos de queda: "SVRS: NF-e fora do ar em AC, AL". O que passa do limite sai contado.
 */
function digestProblemLines(problems: unknown): string[] {
  if (!Array.isArray(problems)) return [];
  const lines = (problems as DigestProblem[]).flatMap(({ document, authorizer, state, ufs }) => {
    const change = serviceChange({
      type: 'SERVICE_DOWN',
      serviceId: `${document}:${ufs[0]}`,
      currentState: state,
      occurredAt: '',
      payload: { authorizer },
    });
    return change ? [{ text: change.what + ufs.join(', '), services: ufs.length }] : [];
  });
  const hidden = lines.slice(MAX_DIGEST_PROBLEMS).reduce((sum, l) => sum + l.services, 0);
  return [
    ...lines.slice(0, MAX_DIGEST_PROBLEMS).map((l) => l.text),
    ...(hidden > 0 ? [`e mais ${hidden} ${hidden === 1 ? 'serviço' : 'serviços'}`] : []),
  ];
}

/**
 * Descrição de um evento, comum a todos os canais. Para eventos de serviço traz
 * "NF-e fora do ar em SP"; para os demais, usa o título/payload. Só o resumo diário e o
 * lembrete de Nota Técnica com aviso do portal têm mais de uma linha.
 */
export function describeEvent(event: NotificationEventDTO): string {
  const change = serviceChange(event);
  if (change) return change.what + change.uf;
  if (event.type === 'SOURCE_DEGRADED' && event.source) {
    return `A fonte ${event.source} trouxe menos serviços do que o esperado`;
  }
  if (event.type === 'SOURCE_RECOVERED' && event.source) {
    return `A fonte ${event.source} voltou a trazer os serviços esperados`;
  }
  if (event.type === 'TECHNICAL_NOTE') {
    const title = typeof event.payload?.title === 'string' ? event.payload.title : 'Nota Técnica';
    const document = event.payload?.document;
    // O título nem sempre diz o documento ("Nota Técnica 2026.004" do NF3e).
    return typeof document === 'string' ? `[${DOC_LABEL[document] ?? document}] ${title}` : title;
  }
  if (event.type === 'TECHNICAL_NOTE_REMINDER') return reminderText(event.payload ?? {});
  if (event.type === 'MAINTENANCE_ANNOUNCED' || event.type === 'MAINTENANCE_CHANGED') {
    return describeMaintenance(event);
  }
  if (event.type === 'OFFICIAL_PUBLICATION') {
    const p = event.payload ?? {};
    const title = typeof p.title === 'string' ? p.title : 'Publicação';
    const kind = typeof p.category === 'string' ? PUBLICATION_LABEL[p.category] : undefined;
    const docs = documentLabels(p.documents);
    const prefix = [kind, docs.length > 0 ? docs.join(', ') : undefined]
      .filter(Boolean)
      .join(' · ');
    return prefix ? `[${prefix}] ${title}` : title;
  }
  if (event.type === 'DAILY_DIGEST') {
    const p = event.payload ?? {};
    const avail =
      typeof p.availability === 'number' ? `${p.availability.toLocaleString('pt-BR')}%` : 'n/d';
    const op = typeof p.operational === 'number' ? p.operational : 'n/d';
    const total = typeof p.total === 'number' ? p.total : 'n/d';
    const degraded = Array.isArray(p.degradedSources) ? p.degradedSources : [];
    const degradedTxt = degraded.length > 0 ? ` · fontes com falha: ${degraded.join(', ')}` : '';
    const unreadTxt =
      typeof p.unread === 'number' && p.unread > 0 ? ` · ${p.unread} sem leitura` : '';
    return [
      `Disponibilidade ${avail} · ${op}/${total} no ar${unreadTxt}${degradedTxt}`,
      ...digestProblemLines(p.problems),
    ].join('\n');
  }
  if (event.type === 'COLLECTION_STALE') {
    const p = event.payload ?? {};
    const minutes = typeof p.minutesSince === 'number' ? p.minutesSince : null;
    const since = minutes === null ? 'há tempo demais' : `há ${durationText(minutes)}`;
    return `Nenhuma coleta nova ${since}: o painel e a API mostram dados antigos`;
  }
  if (event.type === 'COLLECTION_RECOVERED') {
    const { minutes } = event.payload ?? {};
    const span = typeof minutes === 'number' ? `, depois de ${durationText(minutes)} parada` : '';
    return `A coleta voltou${span}: o painel e a API estão em dia`;
  }
  if (event.type === 'BRAZIL_PROBE_STALE') {
    const p = event.payload ?? {};
    const minutes = typeof p.minutesSince === 'number' ? p.minutesSince : null;
    const since = minutes === null ? 'há tempo demais' : `há ${durationText(minutes)}`;
    const reason = typeof p.reason === 'string' && p.reason ? ` (último erro: ${p.reason})` : '';
    return `A medida do tempo de resposta feita de São Paulo não chega ${since}${reason}`;
  }
  if (event.type === 'BRAZIL_PROBE_RECOVERED') {
    const { minutes } = event.payload ?? {};
    const span =
      typeof minutes === 'number' ? `, depois de ${durationText(minutes)} sem chegar` : '';
    return `A medida do tempo de resposta feita de São Paulo voltou${span}`;
  }
  if (event.type === 'NFSE_DOWN' || event.type === 'NFSE_RECOVERED') {
    const p = event.payload ?? {};
    const name = typeof p.name === 'string' && p.name ? p.name : 'API da NFS-e Nacional';
    const since = hourInBrasilia(p.since);
    if (event.type === 'NFSE_DOWN') {
      const from = since ? ` desde as ${since} (horário de Brasília)` : '';
      const why = typeof p.detail === 'string' && p.detail ? `: ${p.detail}` : '';
      return `${name} fora do ar${from}${why}`;
    }
    const minutes = typeof p.minutes === 'number' ? p.minutes : null;
    const span = minutes === null ? '' : `, depois de ${durationText(minutes)} fora`;
    return `${name} voltou a responder${span}`;
  }
  return labelFor(event.type).title;
}
