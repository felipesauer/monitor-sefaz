import { UF_INFO, type UF } from '@monitor-sefaz/catalog';
import {
  DocumentType,
  notificationEventTypeSchema,
  type NotificationEventType,
} from '@monitor-sefaz/contracts';
import type { Channel, DeliveryOptions } from './channels/Channel.js';
import { DiscordChannel } from './channels/DiscordChannel.js';
import { GoogleChatChannel } from './channels/GoogleChatChannel.js';
import { NtfyChannel } from './channels/NtfyChannel.js';
import { SlackChannel } from './channels/SlackChannel.js';
import { TeamsChannel } from './channels/TeamsChannel.js';
import { TelegramChannel } from './channels/TelegramChannel.js';
import { WebhookChannel } from './channels/WebhookChannel.js';
import { parseDigestHour } from './digest.js';

/** Fonte de variáveis de ambiente (process.env ou um objeto nos testes). */
export type Env = Record<string, string | undefined>;

/** Configuração resolvida do notifier. */
export interface NotifierConfig {
  /** Canais ativos (só os que têm as vars necessárias). */
  readonly channels: Channel[];
  /** Filtro de tipos de evento; `null` = todos. */
  readonly eventFilter: Set<NotificationEventType> | null;
  /** UFs dos avisos de serviço (NOTIFY_UFS); `null` ou ausente = todas. */
  readonly ufFilter?: ReadonlySet<string> | null;
  /**
   * Documentos dos avisos de serviço e das paradas do SVRS (NOTIFY_DOCUMENTS); `null` ou
   * ausente = todos.
   */
  readonly documentFilter?: ReadonlySet<string> | null;
  /**
   * Erros de configuração que desligam avisos sem mais nenhum sinal, em linhas
   * prontas para o log. Nunca trazem o valor de uma variável secreta.
   */
  readonly warnings?: readonly string[];
  /** Teto de tempo (ms) por canal em cada `notify`; veja `DeliveryOptions.maxTotalMs`. */
  readonly maxTotalMs?: number;
}

const EVENT_TYPES: ReadonlySet<string> = new Set(notificationEventTypeSchema.options);

/** Variáveis que não fazem nada sozinhas, e a que falta a cada uma. */
const DEPENDS_ON: readonly (readonly [set: string, missing: string])[] = [
  ['NOTIFY_TELEGRAM_BOT_TOKEN', 'NOTIFY_TELEGRAM_CHAT_ID'],
  ['NOTIFY_TELEGRAM_CHAT_ID', 'NOTIFY_TELEGRAM_BOT_TOKEN'],
  ['NOTIFY_NTFY_TOKEN', 'NOTIFY_NTFY_URL'],
  ['NOTIFY_WEBHOOK_SECRET', 'NOTIFY_WEBHOOK_URL'],
];

/** Variáveis com o endereço de um canal. */
const ADDRESSES = [
  'NOTIFY_DISCORD_WEBHOOK_URL',
  'NOTIFY_SLACK_WEBHOOK_URL',
  'NOTIFY_TEAMS_WEBHOOK_URL',
  'NOTIFY_GOOGLE_CHAT_WEBHOOK_URL',
  'NOTIFY_NTFY_URL',
  'NOTIFY_WEBHOOK_URL',
] as const;

/** O que um filtro em lista aceita e como o log fala dele. */
interface ListFilter<T extends string> {
  /** O valor canônico do que a pessoa escreveu, ou `undefined` se não existe. */
  readonly resolve: (value: string) => T | undefined;
  /** "não é um tipo de evento". */
  readonly unknown: string;
  /** "nenhum tipo válido: nenhum aviso vai sair". */
  readonly empty: string;
}

const EVENTS: ListFilter<NotificationEventType> = {
  resolve: (value) => {
    const type = value.toUpperCase();
    return EVENT_TYPES.has(type) ? (type as NotificationEventType) : undefined;
  },
  unknown: 'não é um tipo de evento',
  empty: 'nenhum tipo válido: nenhum aviso vai sair',
};

const UFS: ListFilter<UF> = {
  resolve: (value) => {
    const uf = value.toUpperCase();
    return Object.hasOwn(UF_INFO, uf) ? (uf as UF) : undefined;
  },
  unknown: 'não é a sigla de uma UF',
  empty: 'nenhuma UF válida: nenhum aviso de serviço vai sair',
};

const DOCUMENTS: ListFilter<DocumentType> = {
  // "NF-e", como se lê no site, também vale.
  resolve: (value) => {
    const wanted = value.replace(/-/g, '').toLowerCase();
    return Object.values(DocumentType).find((document) => document.toLowerCase() === wanted);
  },
  unknown: 'não é um documento monitorado',
  empty: 'nenhum documento válido: nenhum aviso de serviço vai sair',
};

/** Lê um filtro em lista (csv), em qualquer caixa; o que não existe vira aviso. */
function parseFilter<T extends string>(
  name: string,
  raw: string | undefined,
  { resolve, unknown, empty }: ListFilter<T>,
  warnings: string[]
): Set<T> | null {
  if (!raw?.trim()) return null;
  const values = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const filter = new Set<T>();
  for (const value of values) {
    const known = resolve(value);
    if (known !== undefined) {
      filter.add(known);
    } else {
      // Só repete o que parece um nome: alguém pode ter colado uma URL aqui.
      const shown = /^[\w -]{1,40}$/.test(value) ? `"${value}"` : 'um dos valores';
      warnings.push(`${name}: ${shown} ${unknown} e foi ignorado`);
    }
  }
  if (filter.size === 0) warnings.push(`${name} não tem ${empty}`);
  return filter;
}

/** O erro de um endereço que faria todo envio falhar, ou `null` se ele serve. Não cita o valor. */
function addressProblem(name: (typeof ADDRESSES)[number], raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'só tem espaços';
  if (/^["'].*["']$/.test(value)) return 'está entre aspas: deixe só o endereço';
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') {
    return 'não é um endereço completo, que começa com https://';
  }
  if (name === 'NOTIFY_NTFY_URL' && !/[^/]/.test(url.pathname)) {
    return 'não tem o tópico no fim, como em https://ntfy.sh/topico';
  }
  return null;
}

/** Os canais que têm endereço, mas não entregariam nenhum aviso. */
function addressWarnings(env: Env): string[] {
  const warnings: string[] = [];
  for (const name of ADDRESSES) {
    const raw = env[name];
    const problem = raw ? addressProblem(name, raw) : null;
    if (problem) warnings.push(`${name} ${problem}. Nenhum aviso vai sair por esse canal`);
  }
  const chatId = env.NOTIFY_TELEGRAM_CHAT_ID;
  if (chatId && !chatId.trim()) {
    warnings.push('NOTIFY_TELEGRAM_CHAT_ID só tem espaços. Nenhum aviso vai sair por esse canal');
  }
  return warnings;
}

/** O que está em NOTIFY_DIGEST_HOUR, mas não faz o resumo diário sair. */
function digestWarnings(
  raw: string | undefined,
  eventFilter: Set<NotificationEventType> | null
): string[] {
  if (!raw?.trim()) return [];
  if (parseDigestHour(raw) === null) {
    return [
      'NOTIFY_DIGEST_HOUR precisa ser só a hora em UTC, um número de 0 a 23 (ex.: 12): ' +
        'o resumo diário está desligado',
    ];
  }
  // O filtro sem nenhum tipo válido já tem o próprio aviso.
  if (eventFilter && eventFilter.size > 0 && !eventFilter.has('DAILY_DIGEST')) {
    return [
      'NOTIFY_DIGEST_HOUR está definida, mas NOTIFY_EVENTS não tem DAILY_DIGEST: ' +
        'o resumo diário não vai sair',
    ];
  }
  return [];
}

/**
 * Monta a configuração do notifier a partir do ambiente. Cada canal só é ativado
 * quando SUAS variáveis existem: sem nenhuma var, `channels` fica vazio e o
 * Notifier vira no-op (zero efeito no pipeline atual). NOTIFY_EVENTS (csv) filtra
 * os tipos, em qualquer caixa; ausente = todos. O que está configurado errado e
 * desligaria avisos em silêncio volta em `warnings`, para quem chama pôr no log.
 *
 * Vars:
 * - NOTIFY_DISCORD_WEBHOOK_URL
 * - NOTIFY_SLACK_WEBHOOK_URL
 * - NOTIFY_TELEGRAM_BOT_TOKEN + NOTIFY_TELEGRAM_CHAT_ID (ambos obrigatórios)
 * - NOTIFY_TEAMS_WEBHOOK_URL (webhook de um fluxo do Workflows do Teams)
 * - NOTIFY_GOOGLE_CHAT_WEBHOOK_URL (webhook de um espaço do Google Chat)
 * - NOTIFY_NTFY_URL (tópico do ntfy; + NOTIFY_NTFY_TOKEN opcional, para tópico protegido)
 * - NOTIFY_WEBHOOK_URL (+ NOTIFY_WEBHOOK_SECRET opcional, para assinar com HMAC-SHA256)
 * - NOTIFY_EVENTS (ex.: "SERVICE_DOWN,SERVICE_RECOVERED")
 * - NOTIFY_UFS (ex.: "MT,MS") e NOTIFY_DOCUMENTS (ex.: "NFe,CTe"): só nos avisos de serviço;
 *   NOTIFY_DOCUMENTS vale também para as paradas anunciadas pelo SVRS
 * - NOTIFY_DIGEST_HOUR: quem agenda o resumo a lê com `parseDigestHour`; aqui, só os avisos
 */
export function parseNotifierConfig(env: Env, opts: DeliveryOptions = {}): NotifierConfig {
  const channels: Channel[] = [];

  const discord = env.NOTIFY_DISCORD_WEBHOOK_URL;
  if (discord) channels.push(new DiscordChannel(discord, opts));

  const slack = env.NOTIFY_SLACK_WEBHOOK_URL;
  if (slack) channels.push(new SlackChannel(slack, opts));

  const botToken = env.NOTIFY_TELEGRAM_BOT_TOKEN;
  const chatId = env.NOTIFY_TELEGRAM_CHAT_ID;
  if (botToken && chatId) channels.push(new TelegramChannel(botToken, chatId, opts));

  const teams = env.NOTIFY_TEAMS_WEBHOOK_URL;
  if (teams) channels.push(new TeamsChannel(teams, opts));

  const googleChat = env.NOTIFY_GOOGLE_CHAT_WEBHOOK_URL;
  if (googleChat) channels.push(new GoogleChatChannel(googleChat, opts));

  const ntfy = env.NOTIFY_NTFY_URL;
  const ntfyToken = env.NOTIFY_NTFY_TOKEN?.trim() || undefined;
  if (ntfy) channels.push(new NtfyChannel(ntfy, opts, ntfyToken));

  const webhook = env.NOTIFY_WEBHOOK_URL;
  const webhookSecret = env.NOTIFY_WEBHOOK_SECRET?.trim() || undefined;
  if (webhook) channels.push(new WebhookChannel(webhook, opts, webhookSecret));

  const warnings = DEPENDS_ON.filter(([set, missing]) => env[set]?.trim() && !env[missing]).map(
    ([set, missing]) => `${set} está definida, mas falta ${missing}: ${set} foi ignorada`
  );
  warnings.push(...addressWarnings(env));
  const eventFilter = parseFilter('NOTIFY_EVENTS', env.NOTIFY_EVENTS, EVENTS, warnings);
  const ufFilter = parseFilter('NOTIFY_UFS', env.NOTIFY_UFS, UFS, warnings);
  const documentFilter = parseFilter('NOTIFY_DOCUMENTS', env.NOTIFY_DOCUMENTS, DOCUMENTS, warnings);
  warnings.push(...digestWarnings(env.NOTIFY_DIGEST_HOUR, eventFilter));

  return {
    channels,
    eventFilter,
    ufFilter,
    documentFilter,
    warnings,
    maxTotalMs: opts.maxTotalMs,
  };
}
