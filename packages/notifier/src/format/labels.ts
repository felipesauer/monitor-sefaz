import type { NotificationEventDTO, NotificationEventType } from '@monitor-sefaz/contracts';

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
  CONTINGENCY_EXITED: { title: '🟢 Saiu de contingência', color: 0x2e_ca_8b },
  TECHNICAL_NOTE: { title: '📄 Nova Nota Técnica', color: 0x00_99_ff },
  OFFICIAL_PUBLICATION: { title: '📰 Nova publicação no Portal da NF-e', color: 0x00_99_ff },
  SOURCE_DEGRADED: { title: '⚠️ Fonte oficial degradada', color: 0xf1_74_25 },
  DAILY_DIGEST: { title: '📊 Resumo diário', color: 0x00_99_ff },
  COLLECTION_STALE: { title: '⏸️ Coleta parada', color: 0xf1_74_25 },
  BRAZIL_PROBE_STALE: { title: '📡 Medida de São Paulo parada', color: 0xf1_74_25 },
};

/** Sigla de exibição de cada documento, com hífen como o público espera. */
const DOC_LABEL: Record<string, string> = {
  NFe: 'NF-e',
  NFCe: 'NFC-e',
  CTe: 'CT-e',
  MDFe: 'MDF-e',
  DCe: 'DC-e',
  BPe: 'BP-e',
  NFCom: 'NFCom',
  NF3e: 'NF3e',
};

/** Nome de cada categoria de publicação, como o portal as chama. */
const PUBLICATION_LABEL: Record<string, string> = {
  legislation: 'Ajuste SINIEF',
  'technical-report': 'Informe Técnico',
};

export function labelFor(type: NotificationEventType): EventLabel {
  return LABELS[type];
}

/**
 * Linha descritiva de um evento, comum a todos os canais. Para eventos de serviço
 * traz "NFe:SP OPERATIONAL → DOWN"; para os demais, usa o título/payload.
 */
export function describeEvent(event: NotificationEventDTO): string {
  if (event.serviceId && event.previousState && event.currentState) {
    return `${event.serviceId}: ${event.previousState} → ${event.currentState}`;
  }
  if (event.type === 'SOURCE_DEGRADED' && event.source) {
    return `Fonte ${event.source} abaixo do piso de cobertura`;
  }
  if (event.type === 'TECHNICAL_NOTE') {
    const title = typeof event.payload?.title === 'string' ? event.payload.title : 'Nota Técnica';
    const document = event.payload?.document;
    // O título nem sempre diz o documento ("Nota Técnica 2026.004" do NF3e).
    return typeof document === 'string' ? `[${DOC_LABEL[document] ?? document}] ${title}` : title;
  }
  if (event.type === 'OFFICIAL_PUBLICATION') {
    const p = event.payload ?? {};
    const title = typeof p.title === 'string' ? p.title : 'Publicação';
    const kind = typeof p.category === 'string' ? PUBLICATION_LABEL[p.category] : undefined;
    const docs = Array.isArray(p.documents)
      ? p.documents.filter((d): d is string => typeof d === 'string').map((d) => DOC_LABEL[d] ?? d)
      : [];
    const prefix = [kind, docs.length > 0 ? docs.join(', ') : undefined]
      .filter(Boolean)
      .join(' · ');
    return prefix ? `[${prefix}] ${title}` : title;
  }
  if (event.type === 'DAILY_DIGEST') {
    const p = event.payload ?? {};
    const avail = typeof p.availability === 'number' ? `${p.availability}%` : 'n/d';
    const op = typeof p.operational === 'number' ? p.operational : 'n/d';
    const total = typeof p.total === 'number' ? p.total : 'n/d';
    const degraded = Array.isArray(p.degradedSources) ? p.degradedSources : [];
    const degradedTxt = degraded.length > 0 ? ` · fontes degradadas: ${degraded.join(', ')}` : '';
    return `Disponibilidade ${avail} · ${op}/${total} no ar${degradedTxt}`;
  }
  if (event.type === 'COLLECTION_STALE') {
    const p = event.payload ?? {};
    const minutes = typeof p.minutesSince === 'number' ? p.minutesSince : null;
    const since = minutes === null ? 'há tempo demais' : `há ${minutes} min`;
    return `Nenhuma coleta nova ${since}: o painel e a API mostram dados antigos`;
  }
  if (event.type === 'BRAZIL_PROBE_STALE') {
    const p = event.payload ?? {};
    const minutes = typeof p.minutesSince === 'number' ? p.minutesSince : null;
    const since = minutes === null ? 'há tempo demais' : `há ${minutes} min`;
    const reason = typeof p.reason === 'string' && p.reason ? ` (último erro: ${p.reason})` : '';
    return `O Worker de São Paulo não entrega medida de latência ${since}${reason}`;
  }
  return labelFor(event.type).title;
}
