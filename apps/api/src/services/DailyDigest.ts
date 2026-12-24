import type { EnvironmentValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  buildDigestEvent,
  describeFailures,
  utcDate,
  type Notifier,
  type PendingDelivery,
} from '@monitor-sefaz/notifier';
import type { DigestState } from '../store/DigestState.js';
import type { SummaryService } from './SummaryService.js';

/**
 * Resumo diário (`DAILY_DIGEST`) do self-host, com a mesma regra da coleta do
 * Actions: sai na primeira rodada a partir da hora configurada (UTC), uma vez por
 * dia. O dia só conta como enviado quando algum canal entrega, então uma falha de
 * rede é tentada de novo na rodada seguinte. Se só um canal falhou, é ele que fica devendo.
 */
export class DailyDigest {
  /** Rodadas simultâneas no boot não podem mandar o resumo duas vezes. */
  private sending = false;
  /** Dia do último envio, também na memória: o Redis pode aceitar leitura e recusar escrita. */
  private lastDate: string | null = null;

  constructor(
    private readonly hour: number | null,
    private readonly notifier: Notifier,
    private readonly state: DigestState,
    private readonly summaryService: SummaryService,
    /** Recebe cada canal que não entregou, com o motivo (sem URL nem token). */
    private readonly onFailure: (failure: string) => void = () => {}
  ) {}

  /**
   * Manda o resumo se for a hora. Devolve se algum canal o entregou; `onUndelivered` recebe,
   * nesse caso, os canais que ainda não o têm.
   */
  public async sendIfDue(
    env: EnvironmentValue,
    services: ServiceStatusDTO[],
    now: Date,
    onUndelivered: (pending: readonly PendingDelivery[]) => Promise<void> = async () => {}
  ): Promise<boolean> {
    if (this.hour === null || !this.notifier.enabled || this.sending) return false;
    this.sending = true;
    try {
      const event = buildDigestEvent(
        this.summaryService.build(env, services, now.toISOString()),
        this.hour,
        now,
        this.lastDate === utcDate(now) ? this.lastDate : await this.state.getLastDate(),
        services
      );
      if (!event) return false;
      const result = await this.notifier.notify([event]);
      for (const failure of describeFailures(result)) this.onFailure(failure);
      if (result.sent === 0) return false;
      this.lastDate = utcDate(now);
      if (result.undelivered) await onUndelivered(result.undelivered);
      await this.state.setLastDate(this.lastDate);
      return true;
    } finally {
      this.sending = false;
    }
  }
}
