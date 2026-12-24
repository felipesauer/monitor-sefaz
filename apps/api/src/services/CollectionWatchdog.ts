import {
  COLLECTION_REMIND_EVERY_MS,
  COLLECTION_STALE_AFTER_MS,
  type EnvironmentValue,
} from '@monitor-sefaz/contracts';
import {
  describeFailures,
  PENDING_MAX_AGE_MS,
  type Notifier,
  type NotifyResult,
  type PendingDelivery,
} from '@monitor-sefaz/notifier';

/** Uma parada que algum canal ficou sabendo, em ms. */
interface ToldOutage {
  /** A última rodada gravada antes dela, ou o início da API. */
  readonly stoppedAt: number;
  readonly lastCollectionAt?: string;
  /** Quando a vigia viu a volta, enquanto o aviso dela não é entregue. */
  backAt?: number;
}

/**
 * Vigia da coleta do self-host: sem rodada gravada por 30 min, manda
 * `COLLECTION_STALE`, e de novo a cada 6 h enquanto seguir assim. Sem ele, uma fonte
 * bloqueada ou o Redis recusando escrita calavam os avisos, e o silêncio parecia
 * "tudo no ar". Quando ela volta, quem foi avisado recebe `COLLECTION_RECOVERED`. É a regra
 * do vigia do Worker, com o estado na memória: um reinício recomeça a contagem.
 */
export class CollectionWatchdog {
  /** Hora (ms) da última rodada gravada por ambiente; antes da primeira, vale o início. */
  private readonly savedAt = new Map<EnvironmentValue, number>();
  /** Hora (ms) do último aviso da parada em curso, por ambiente. */
  private readonly alertedAt = new Map<EnvironmentValue, number>();
  /** A parada avisada que ainda não teve o aviso da volta, por ambiente. */
  private readonly told = new Map<EnvironmentValue, ToldOutage>();
  /** O último aviso que chegou a um canal e não a outro, com os que faltam. */
  private readonly owed = new Map<EnvironmentValue, readonly PendingDelivery[]>();
  private readonly startedAt: number;

  constructor(
    private readonly notifier: Notifier,
    private readonly now: () => number,
    private readonly logError: (message: string) => void
  ) {
    this.startedAt = now();
  }

  /** A rodada foi gravada, ou não havia o que gravar neste ambiente: a contagem recomeça. */
  public roundSaved(env: EnvironmentValue): void {
    this.savedAt.set(env, this.now());
    this.alertedAt.delete(env);
  }

  /** Avisa se for a hora. O aviso que nenhum canal entregou é tentado de novo na próxima. */
  public async check(env: EnvironmentValue): Promise<void> {
    if (!this.notifier.enabled) return;
    const now = this.now();
    const saved = this.savedAt.get(env);
    const stalledMs = now - (saved ?? this.startedAt);
    const previous = this.alertedAt.get(env);
    await this.sendOwed(env, stalledMs >= COLLECTION_STALE_AFTER_MS, now);
    if (stalledMs < COLLECTION_STALE_AFTER_MS) return this.tellRecovery(env, now);
    if (previous !== undefined && now - previous < COLLECTION_REMIND_EVERY_MS) return;

    const minutesSince = Math.floor(stalledMs / 60_000);
    this.logError(`Coleta de ${env} parada: nenhuma rodada gravada há ${minutesSince} min`);
    // Antes do envio: com a rodada presa, o cron confere de novo sem esperar este acabar.
    this.alertedAt.set(env, now);
    // Parou de novo: a volta anterior, se ninguém a recebeu, não vale mais.
    if (previous === undefined) this.told.delete(env);
    const lastCollectionAt = saved === undefined ? undefined : new Date(saved).toISOString();
    const result = await this.notifier.notify([
      {
        type: 'COLLECTION_STALE',
        occurredAt: new Date(now).toISOString(),
        payload: {
          environment: env,
          minutesSince,
          ...(lastCollectionAt ? { lastCollectionAt } : {}),
        },
      },
    ]);
    this.settle(env, result, 'Aviso de coleta parada');
    if (result.sent > 0) {
      this.told.set(env, {
        stoppedAt: saved ?? this.startedAt,
        ...(lastCollectionAt ? { lastCollectionAt } : {}),
      });
    }
    // Sem falha e sem envio, o `NOTIFY_EVENTS` deixou este aviso de fora: nada a repetir.
    if (result.sent > 0 || result.failed === 0 || this.alertedAt.get(env) !== now) return;
    if (previous === undefined) this.alertedAt.delete(env);
    else this.alertedAt.set(env, previous);
  }

  /** Põe as falhas no log e, se algum canal recebeu, guarda os que ficaram sem o aviso. */
  private settle(env: EnvironmentValue, result: NotifyResult, what: string): void {
    for (const failure of describeFailures(result)) {
      this.logError(`${what} não entregue: ${failure}`);
    }
    // Sem nenhuma entrega, o aviso inteiro é montado de novo, com a hora atualizada.
    if (result.sent > 0 && result.undelivered) this.owed.set(env, result.undelivered);
  }

  /** Manda o aviso só aos canais que ficaram sem ele, enquanto ainda for verdade. */
  private async sendOwed(env: EnvironmentValue, stalled: boolean, now: number): Promise<void> {
    const owed = (this.owed.get(env) ?? []).filter(
      ({ event }) =>
        (event.type === 'COLLECTION_STALE') === stalled &&
        now - Date.parse(event.occurredAt) < PENDING_MAX_AGE_MS
    );
    // Antes do envio, como nos outros: o cron que pula uma rodada presa não repete o aviso.
    this.owed.delete(env);
    if (owed.length === 0) return;
    const { undelivered } = await this.notifier.notify([], owed);
    if (undelivered && !this.owed.has(env)) this.owed.set(env, undelivered);
  }

  /** Avisa da volta a quem soube da parada; sem entrega, tenta de novo por até 1 hora. */
  private async tellRecovery(env: EnvironmentValue, now: number): Promise<void> {
    const outage = this.told.get(env);
    const saved = this.savedAt.get(env);
    if (!outage || saved === undefined || saved <= outage.stoppedAt) return;
    const backAt = (outage.backAt ??= saved);
    // Antes do envio, como na parada: o cron que pula uma rodada presa não repete o aviso.
    this.told.delete(env);
    const { stoppedAt, lastCollectionAt } = outage;
    const result = await this.notifier.notify([
      {
        type: 'COLLECTION_RECOVERED',
        occurredAt: new Date(backAt).toISOString(),
        payload: {
          environment: env,
          minutes: Math.floor((backAt - stoppedAt) / 60_000),
          ...(lastCollectionAt ? { lastCollectionAt } : {}),
        },
      },
    ]);
    this.settle(env, result, 'Aviso da volta da coleta');
    const retry = result.sent === 0 && result.failed > 0 && now - backAt < PENDING_MAX_AGE_MS;
    if (retry && !this.told.has(env)) this.told.set(env, outage);
  }
}
