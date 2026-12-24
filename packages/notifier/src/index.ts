export { detectTransitions } from './diff.js';

// Resumo diário (regra pura; quem chama guarda o dia do último envio)
export {
  buildDigestEvent,
  parseDigestHour,
  utcDate,
  type DigestProblem,
  type DigestService,
} from './digest.js';

// Formatters (funções puras evento → payload)
export { toDiscordPayload, type DiscordPayload } from './format/discord.js';
export { toSlackPayload, type SlackPayload } from './format/slack.js';
export { toTelegramPayload, type TelegramPayload } from './format/telegram.js';
export { toTeamsPayload, type TeamsPayload } from './format/teams.js';
export { toGoogleChatPayload, type GoogleChatPayload } from './format/googleChat.js';
export { toNtfyPayload, type NtfyPayload } from './format/ntfy.js';
export { labelFor, labelForEvent, describeEvent, type EventLabel } from './format/labels.js';

// Canais (I/O via fetch injetável)
export {
  postJson,
  type Channel,
  type ChannelMessage,
  type FetchLike,
  type FetchResponse,
  type DeliveryOptions,
  type BodyHeaders,
} from './channels/Channel.js';
export { DeliveryError, describeFailures, type DeliveryFailure } from './channels/DeliveryError.js';
export { DiscordChannel } from './channels/DiscordChannel.js';
export { SlackChannel } from './channels/SlackChannel.js';
export { TelegramChannel } from './channels/TelegramChannel.js';
export { TeamsChannel } from './channels/TeamsChannel.js';
export { GoogleChatChannel } from './channels/GoogleChatChannel.js';
export { NtfyChannel } from './channels/NtfyChannel.js';
export { WebhookChannel } from './channels/WebhookChannel.js';

// Assinatura do webhook genérico (HMAC-SHA256; quem recebe usa verifyWebhookSignature)
export {
  signWebhookBody,
  verifyWebhookSignature,
  webhookSignatureHeaders,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  WEBHOOK_DEFAULT_TOLERANCE_S,
  type VerifyWebhookOptions,
} from './signature.js';

// Config + orquestrador
export { parseNotifierConfig, type Env, type NotifierConfig } from './config.js';
export { Notifier, type NotifyResult } from './Notifier.js';

// O que uma rodada não entregou, para a seguinte tentar de novo
export {
  pendingToRetry,
  PENDING_MAX_AGE_MS,
  PENDING_PUBLICATION_MAX_AGE_MS,
  type PendingDelivery,
  type StateOf,
} from './pending.js';
