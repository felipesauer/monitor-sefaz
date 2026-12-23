import {
  COLLECTION_REMIND_EVERY_MS,
  COLLECTION_STALE_AFTER_MS,
  type EnvironmentValue,
} from '@monitor-sefaz/contracts';
import { describeFailures, PENDING_MAX_AGE_MS, type Notifier } from '@monitor-sefaz/notifier';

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
    for (const failure of describeFailures(result)) {
      this.logError(`Aviso de coleta parada não entregue: ${failure}`);
    }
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
    for (const failure of describeFailures(result)) {
      this.logError(`Aviso da volta da coleta não entregue: ${failure}`);
    }
    const retry = result.sent === 0 && result.failed > 0 && now - backAt < PENDING_MAX_AGE_MS;
    if (retry && !this.told.has(env)) this.told.set(env, outage);
  }
}
