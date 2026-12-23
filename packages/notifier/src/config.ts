import { notificationEventTypeSchema, type NotificationEventType } from '@monitor-sefaz/contracts';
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

/** Lê o NOTIFY_EVENTS, em qualquer caixa; o que não é tipo de evento vira aviso. */
function parseEventFilter(
  raw: string | undefined,
  warnings: string[]
): Set<NotificationEventType> | null {
  if (!raw?.trim()) return null;
  const names = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const filter = new Set<NotificationEventType>();
  for (const name of names) {
    const type = name.toUpperCase();
    if (EVENT_TYPES.has(type)) {
      filter.add(type as NotificationEventType);
    } else {
      // Só repete o que parece nome de evento: alguém pode ter colado uma URL aqui.
      const shown = /^[\w -]{1,40}$/.test(name) ? `"${name}"` : 'um dos valores';
      warnings.push(`NOTIFY_EVENTS: ${shown} não é um tipo de evento e foi ignorado`);
    }
  }
  if (filter.size === 0) {
    warnings.push('NOTIFY_EVENTS não tem nenhum tipo válido: nenhum aviso vai sair');
  }
  return filter;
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
  const eventFilter = parseEventFilter(env.NOTIFY_EVENTS, warnings);
  warnings.push(...digestWarnings(env.NOTIFY_DIGEST_HOUR, eventFilter));

  return { channels, eventFilter, warnings, maxTotalMs: opts.maxTotalMs };
}
