import {
  COLLECTION_REMIND_EVERY_MS,
  COLLECTION_STALE_AFTER_MS,
  type EnvironmentValue,
} from '@monitor-sefaz/contracts';
import { describeFailures, type Notifier } from '@monitor-sefaz/notifier';

/**
 * Vigia da coleta do self-host: sem rodada gravada por 30 min, manda
 * `COLLECTION_STALE`, e de novo a cada 6 h enquanto seguir assim. Sem ele, uma fonte
 * bloqueada ou o Redis recusando escrita calavam os avisos, e o silêncio parecia
 * "tudo no ar". É a regra do vigia do Worker, com o estado na memória: um reinício
 * recomeça a contagem.
 */
export class CollectionWatchdog {
  /** Hora (ms) da última rodada gravada por ambiente; antes da primeira, vale o início. */
  private readonly savedAt = new Map<EnvironmentValue, number>();
  /** Hora (ms) do último aviso da parada em curso, por ambiente. */
  private readonly alertedAt = new Map<EnvironmentValue, number>();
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
    if (stalledMs < COLLECTION_STALE_AFTER_MS) return;
    if (previous !== undefined && now - previous < COLLECTION_REMIND_EVERY_MS) return;

    const minutesSince = Math.floor(stalledMs / 60_000);
    this.logError(`Coleta de ${env} parada: nenhuma rodada gravada há ${minutesSince} min`);
    // Antes do envio: com a rodada presa, o cron confere de novo sem esperar este acabar.
    this.alertedAt.set(env, now);
    const result = await this.notifier.notify([
      {
        type: 'COLLECTION_STALE',
        occurredAt: new Date(now).toISOString(),
        payload: {
          environment: env,
          minutesSince,
          ...(saved === undefined ? {} : { lastCollectionAt: new Date(saved).toISOString() }),
        },
      },
    ]);
    for (const failure of describeFailures(result)) {
      this.logError(`Aviso de coleta parada não entregue: ${failure}`);
    }
    // Sem falha e sem envio, o `NOTIFY_EVENTS` deixou este aviso de fora: nada a repetir.
    if (result.sent > 0 || result.failed === 0 || this.alertedAt.get(env) !== now) return;
    if (previous === undefined) this.alertedAt.delete(env);
    else this.alertedAt.set(env, previous);
  }
}
