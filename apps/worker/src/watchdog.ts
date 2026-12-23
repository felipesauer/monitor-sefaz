import { decodeKvRound, KV_ROUND_KEY, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import {
  describeFailures,
  Notifier,
  parseNotifierConfig,
  type FetchLike,
} from '@monitor-sefaz/notifier';
import { dispatchWorkflow, STALE_ISSUE_WORKFLOW, type DispatchEnv } from './dispatch.js';

/**
 * Vigia da coleta. O cron deste Worker roda a cada 5 min e é confiável; o
 * agendador do Actions não é. Então é daqui que se percebe quando a coleta
 * parou (token de despacho vencido, `collect.yml` quebrado, gravação no KV
 * falhando): a rodada no KV envelhece e ninguém mais avisaria.
 */

/** Cadência do cron (wrangler.toml). A janela de aviso tem essa largura. */
export const CRON_INTERVAL_MS = 5 * 60_000;
/** Sem rodada nova há este tempo, a coleta é dada como parada. */
export const STALE_AFTER_MS = 30 * 60_000;
/** Enquanto seguir parada, o aviso se repete neste intervalo. */
export const REMIND_EVERY_MS = 6 * 60 * 60_000;
/** Teto de tempo da entrega do aviso: a issue de coleta parada só é pedida depois dele. */
const NOTIFY_MAX_MS = 15_000;

/**
 * Vars do notifier que o Worker aceita como secrets (`wrangler secret put`). O
 * token do despachante serve também para abrir a issue de coleta parada.
 */
export interface WatchdogEnv extends DispatchEnv {
  HISTORY?: KVNamespace;
  NOTIFY_DISCORD_WEBHOOK_URL?: string;
  NOTIFY_SLACK_WEBHOOK_URL?: string;
  NOTIFY_TELEGRAM_BOT_TOKEN?: string;
  NOTIFY_TELEGRAM_CHAT_ID?: string;
  NOTIFY_TEAMS_WEBHOOK_URL?: string;
  NOTIFY_GOOGLE_CHAT_WEBHOOK_URL?: string;
  NOTIFY_NTFY_URL?: string;
  NOTIFY_NTFY_TOKEN?: string;
  NOTIFY_WEBHOOK_URL?: string;
  NOTIFY_WEBHOOK_SECRET?: string;
}

/**
 * `generatedAt` da rodada gravada, lido só da primeira linha (o resumo): o
 * histórico, que é o grosso do valor, nem passa pelo JSON.parse. Formato
 * inesperado → `null`.
 */
export function lastCollectionAt(roundText: string): string | null {
  const end = roundText.indexOf('\n');
  if (end <= 0) return null;
  try {
    const summary = JSON.parse(roundText.slice(0, end)) as { generatedAt?: unknown };
    const at = summary.generatedAt;
    return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null;
  } catch {
    return null;
  }
}

/**
 * Avisa uma vez quando a idade da rodada cruza `STALE_AFTER_MS` e depois a cada
 * `REMIND_EVERY_MS`. Sem estado guardado: como o cron passa a cada 5 min, cada
 * marco cai em exatamente uma execução (a janela tem a largura do intervalo).
 */
export function shouldAlert(ageMs: number): boolean {
  if (ageMs < STALE_AFTER_MS) return false;
  return (ageMs - STALE_AFTER_MS) % REMIND_EVERY_MS < CRON_INTERVAL_MS;
}

/**
 * Sem rodada legível não há idade para medir, então os marcos vêm do relógio: um
 * a cada `REMIND_EVERY_MS` (0h, 6h, 12h e 18h UTC), também numa execução só.
 */
export function shouldAlertUnreadable(now: number): boolean {
  return now % REMIND_EVERY_MS < CRON_INTERVAL_MS;
}

/**
 * O que vai no lugar da hora quando ela não existe. O `collection-stalled.yml`
 * trata o que não é data ISO como "desconhecida" e abre a issue; com o campo
 * vazio ele olharia a última execução boa do `collect.yml`, que fica verde mesmo
 * quando a gravação no KV falha, e daria a coleta como em dia.
 */
export const UNKNOWN_COLLECTION_AT = 'desconhecida';

export interface FreshnessResult {
  /** ISO da última coleta; `null` quando não há rodada legível no KV. */
  readonly lastCollectionAt: string | null;
  readonly ageMs: number | null;
  /** Rodada velha demais, ausente ou ilegível. */
  readonly stale: boolean;
  /** Se um aviso foi mandado nesta execução. */
  readonly alerted: boolean;
}

/**
 * Lê a rodada, mede a idade e, no marco certo, manda `COLLECTION_STALE` pelos
 * canais configurados e pede ao Actions o `collection-stalled.yml`, que abre (ou
 * comenta) uma issue no repositório: assim o aviso chega por e-mail do GitHub
 * mesmo sem nenhum NOTIFY_*. Rodada ausente ou ilegível também conta como coleta
 * parada: é quando `/status` responde 503. Já uma falha ao ler o KV só vai para o
 * log, porque não diz nada sobre a coleta. Nunca lança: o vigia não pode derrubar
 * o despacho da coleta.
 */
export async function checkFreshness(
  env: WatchdogEnv,
  now: number = Date.now(),
  fetchImpl?: FetchLike
): Promise<FreshnessResult> {
  const none: FreshnessResult = {
    lastCollectionAt: null,
    ageMs: null,
    stale: false,
    alerted: false,
  };
  if (!env.HISTORY) return none;
  try {
    const text = await env.HISTORY.get(KV_ROUND_KEY, { type: 'text' });
    const at = text === null || !decodeKvRound(text) ? null : lastCollectionAt(text);
    const ageMs = at === null ? null : now - Date.parse(at);
    const stale = ageMs === null || ageMs >= STALE_AFTER_MS;
    if (!stale) return { lastCollectionAt: at, ageMs, stale, alerted: false };

    const minutesSince = ageMs === null ? null : Math.floor(ageMs / 60_000);
    console.warn(
      minutesSince === null
        ? `Coleta parada: a rodada no KV está ${text === null ? 'ausente' : 'ilegível'}.`
        : `Coleta parada: a última rodada no KV é de ${at} (há ${minutesSince} min).`
    );
    const due = ageMs === null ? shouldAlertUnreadable(now) : shouldAlert(ageMs);
    if (!due) return { lastCollectionAt: at, ageMs, stale, alerted: false };

    const event: NotificationEventDTO = {
      type: 'COLLECTION_STALE',
      occurredAt: new Date(now).toISOString(),
      payload: minutesSince === null ? {} : { lastCollectionAt: at, minutesSince },
    };
    const notifier = new Notifier(
      parseNotifierConfig(
        {
          NOTIFY_DISCORD_WEBHOOK_URL: env.NOTIFY_DISCORD_WEBHOOK_URL,
          NOTIFY_SLACK_WEBHOOK_URL: env.NOTIFY_SLACK_WEBHOOK_URL,
          NOTIFY_TELEGRAM_BOT_TOKEN: env.NOTIFY_TELEGRAM_BOT_TOKEN,
          NOTIFY_TELEGRAM_CHAT_ID: env.NOTIFY_TELEGRAM_CHAT_ID,
          NOTIFY_TEAMS_WEBHOOK_URL: env.NOTIFY_TEAMS_WEBHOOK_URL,
          NOTIFY_GOOGLE_CHAT_WEBHOOK_URL: env.NOTIFY_GOOGLE_CHAT_WEBHOOK_URL,
          NOTIFY_NTFY_URL: env.NOTIFY_NTFY_URL,
          NOTIFY_NTFY_TOKEN: env.NOTIFY_NTFY_TOKEN,
          NOTIFY_WEBHOOK_URL: env.NOTIFY_WEBHOOK_URL,
          NOTIFY_WEBHOOK_SECRET: env.NOTIFY_WEBHOOK_SECRET,
        },
        { maxTotalMs: NOTIFY_MAX_MS, ...(fetchImpl ? { fetchImpl } : {}) }
      )
    );
    for (const w of notifier.warnings) console.warn(`Configuração das notificações: ${w}`);
    for (const f of describeFailures(await notifier.notify([event]))) {
      console.error(`Aviso de coleta parada não entregue: ${f}`);
    }
    const issue = await dispatchWorkflow(
      env,
      STALE_ISSUE_WORKFLOW,
      {
        last_collection_at: at ?? UNKNOWN_COLLECTION_AT,
        minutes_since: minutesSince === null ? '' : String(minutesSince),
      },
      fetchImpl as unknown as typeof fetch | undefined
    );
    if (!issue.ok) {
      console.error(
        `Issue de coleta parada não pedida (${issue.status ?? 'sem HTTP'}): ${issue.detail}`
      );
    }
    return { lastCollectionAt: at, ageMs, stale, alerted: true };
  } catch (err) {
    console.error(`Vigia da coleta falhou: ${err instanceof Error ? err.message : String(err)}`);
    return none;
  }
}
