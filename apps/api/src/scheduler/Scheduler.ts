import cron, { type ScheduledTask } from 'node-cron';
import { DEFAULT_MIN_COVERAGE_RATIO } from '@monitor-sefaz/catalog';
import type {
  EnvironmentValue,
  NotificationEventDTO,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import {
  describeFailures,
  detectTransitions,
  pendingToRetry,
  type Notifier,
  type PendingDelivery,
} from '@monitor-sefaz/notifier';
import type { NfseSample } from '@monitor-sefaz/core';
import type { StatusStore } from '../store/StatusStore.js';
import type { StatusSource } from '../sources/StatusSource.js';
import { CollectionWatchdog } from '../services/CollectionWatchdog.js';
import type { DailyDigest } from '../services/DailyDigest.js';
import type { NfseMonitor } from '../services/NfseMonitor.js';
import { PendingNotices } from '../services/PendingNotices.js';
import type { PendingNoticesStore } from '../store/PendingNoticesStore.js';

export interface SchedulerOptions {
  readonly cronExpression: string;
  readonly environments: EnvironmentValue[];
}

/** Uma medição da NFS-e Nacional e quando ela começou (ISO 8601). */
interface NfseMeasure {
  readonly samples: NfseSample[];
  readonly at: string;
}

/** Logger mínimo injetável (o Fastify expõe um compatível). */
export interface SchedulerLogger {
  info(msg: string): void;
  error(msg: string): void;
}

/**
 * Idade máxima de uma leitura do snapshot para servir de estado anterior depois
 * de um reinício. Cobre um redeploy ou uma manutenção; acima disso, comparar com
 * o que se sabia antes geraria uma leva de avisos sobre mudanças antigas.
 */
export const RESTORE_MAX_AGE_MS = 6 * 60 * 60_000;

/** Estado de quando a leitura falhou, e não a SEFAZ. */
const UNREAD = 'ERROR';

/**
 * Tempo sem leitura até um serviço sair do snapshot: 12 rodadas na cadência padrão. Antes
 * disso vale o último estado, para uma falha passageira da fonte não o tirar do painel.
 */
export const STALE_SERVICE_MS = 60 * 60_000;

/** O motivo que mais se repete entre as falhas, para o log apontar a causa. */
function mostCommonError(services: readonly ServiceStatusDTO[]): string {
  const counts = new Map<string, number>();
  for (const { error } of services) {
    const reason = error ?? 'motivo desconhecido';
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'motivo desconhecido';
}

/**
 * Agenda e executa as rodadas de checagem. Coleta o status via uma `StatusSource`
 * (SOAP ou scraping da página oficial), persiste no store e publica os serviços
 * que mudaram de estado (para o fan-out em tempo real). Roda dentro da API.
 */
export class Scheduler {
  private task: ScheduledTask | null = null;
  /** Último estado conhecido por `{env}:{id}` para detectar transições. */
  private readonly lastState = new Map<string, string>();
  /**
   * Último estado LIDO (diferente de ERROR) por `{env}:{id}`, só para os avisos: em DOWN,
   * ERROR, OPERATIONAL, a volta é comparada com a queda, e não com a falha de leitura.
   */
  private readonly lastRead = new Map<string, string>();
  /** Avisos que algum canal ainda não recebeu, para a rodada seguinte ou depois de um reinício. */
  private readonly notices: PendingNotices;
  /** Restauração do `lastState` por ambiente, feita uma vez e esperada por todas as rodadas. */
  private readonly restored = new Map<EnvironmentValue, Promise<void>>();
  /** Início da rodada em andamento, ou `null` quando não há nenhuma. */
  private runningSince: number | null = null;
  /** Gravação e avisos da última rodada, o que o encerramento espera. */
  private recording: Promise<void> | null = null;
  private stopping = false;
  /** Vigia da coleta parada; sem notificador, não há a quem avisar. */
  private readonly watchdog?: CollectionWatchdog;

  constructor(
    private readonly source: StatusSource,
    private readonly store: StatusStore,
    private readonly options: SchedulerOptions,
    private readonly logger: SchedulerLogger,
    /** Notificador opcional; quando habilitado, dispara eventos de transição. */
    private readonly notifier?: Notifier,
    /** Função de tempo, injetável para testes. */
    private readonly now: () => number = () => Date.now(),
    /** Resumo diário opcional, conferido ao fim de cada rodada. */
    private readonly digest?: DailyDigest,
    /** Cópia dos avisos pendentes, para sobreviverem a um reinício; sem ela, só na memória. */
    pendingStore?: PendingNoticesStore,
    /** A NFS-e Nacional, medida a cada rodada; sem ela, não é medida. */
    private readonly nfse?: NfseMonitor
  ) {
    this.notices = new PendingNotices((message) => logger.error(message), pendingStore);
    if (notifier) {
      this.watchdog = new CollectionWatchdog(notifier, now, (message) => logger.error(message));
    }
  }

  /** Inicia o cron e dispara uma rodada imediata. */
  public start(): void {
    for (const warning of this.notifier?.warnings ?? []) {
      this.logger.error(`Configuração das notificações: ${warning}`);
    }
    void this.runAll();
    this.task = cron.schedule(this.options.cronExpression, () => {
      void this.runAll();
    });
    this.logger.info(`Scheduler ativo, cron "${this.options.cronExpression}"`);
  }

  /**
   * Para o cron e espera a rodada que já está gravando e avisando. A que ainda lê a fonte é
   * abandonada: ela não gravou nem avisou nada, e a primeira depois do reinício a refaz.
   */
  public async stop(): Promise<void> {
    this.stopping = true;
    this.task?.stop();
    this.task = null;
    // A falha da rodada já foi para o log no `runOnce`.
    await this.recording?.catch(() => {});
  }

  /**
   * Executa uma rodada para todos os ambientes configurados. Se a anterior ainda não
   * terminou (com a SEFAZ lenta, o modo SOAP passa do intervalo do cron), pula esta:
   * a mais antiga terminaria por último, gravaria um estado velho por cima do novo e
   * geraria avisos de queda e volta que não aconteceram.
   */
  public async runAll(): Promise<void> {
    if (this.runningSince !== null) {
      const seconds = Math.round((this.now() - this.runningSince) / 1000);
      this.logger.info(`Rodada pulada: a anterior ainda está em andamento, há ${seconds} s`);
      await this.checkStale();
      return;
    }
    this.runningSince = this.now();
    try {
      // Mede junto, sem atrasar a rodada da SEFAZ (sem internet, cada API espera até 15 s), e
      // grava depois dela, para as duas não mexerem nos avisos pendentes ao mesmo tempo.
      const nfse = this.measureNfse();
      for (const env of this.options.environments) {
        await this.runOnce(env);
      }
      await this.runNfse(await nfse);
    } finally {
      this.runningSince = null;
    }
    await this.checkStale();
  }

  /** Depois da rodada, e não antes: com um cron mais lento que 30 min, seria alarme falso. */
  private async checkStale(): Promise<void> {
    try {
      for (const env of this.options.environments) await this.watchdog?.check(env);
    } catch (err) {
      this.logger.error(`Vigia da coleta falhou: ${err instanceof Error ? err.message : err}`);
    }
  }

  /**
   * Carrega do snapshot o estado que os serviços tinham antes do reinício, para a
   * primeira rodada já acusar o que mudou com a API fora do ar. É lido uma vez só.
   */
  private restoreLastState(env: EnvironmentValue): Promise<void> {
    const pending = this.restored.get(env) ?? this.readLastState(env);
    this.restored.set(env, pending);
    return pending;
  }

  private async readLastState(env: EnvironmentValue): Promise<void> {
    try {
      for (const service of await this.store.getSnapshot(env)) {
        if (this.now() - Date.parse(service.checkedAt) > RESTORE_MAX_AGE_MS) continue;
        const key = `${env}:${service.id}`;
        this.lastState.set(key, service.state);
        // Parou numa falha de leitura: o que se sabia antes dela está no histórico.
        const read =
          service.state === UNREAD
            ? (await this.store.getHistory(env, service.id, '6h'))
                .filter((p) => p.state !== UNREAD)
                .at(-1)?.state
            : service.state;
        if (read !== undefined) this.lastRead.set(key, read);
      }
    } catch (err) {
      this.logger.error(
        `Estado anterior de ${env} não lido; a rodada só semeia: ${err instanceof Error ? err.message : err}`
      );
    }
  }

  /** O que a rodada anterior não entregou e ainda vale; o resto é descartado, com log. */
  private stillPending(env: EnvironmentValue): PendingDelivery[] {
    const { retry, dropped } = pendingToRetry(
      this.notices.get(env),
      (event) =>
        this.lastRead.get(`${env}:${event.serviceId}`) as ServiceStatusDTO['state'] | undefined,
      this.now()
    );
    for (const line of dropped) this.logger.info(`Notificações ${env}: ${line}`);
    return retry;
  }

  /**
   * A medição da NFS-e Nacional e a hora em que começou, ou `null` sem ela ou se falhou (com
   * log). Não rejeita. A hora é a da medição, e não a da gravação, que espera a rodada da
   * SEFAZ (no modo SOAP, minutos).
   */
  private async measureNfse(): Promise<NfseMeasure | null> {
    if (!this.nfse) return null;
    const at = new Date(this.now()).toISOString();
    try {
      return { samples: await this.nfse.check(), at };
    } catch (err) {
      this.logger.error(
        `Falha na medição da NFS-e Nacional: ${err instanceof Error ? err.message : err}`
      );
      return null;
    }
  }

  /** Grava a rodada da NFS-e Nacional, se houve medição, e espera os avisos dela. */
  private async runNfse(measure: NfseMeasure | null): Promise<void> {
    if (!this.nfse || !measure || this.stopping) return;
    this.recording = this.recordNfse(this.nfse, measure);
    try {
      await this.recording;
    } catch (err) {
      this.logger.error(
        `Falha na rodada da NFS-e Nacional: ${err instanceof Error ? err.message : err}`
      );
    }
  }

  /**
   * Grava a rodada e avisa as quedas e as voltas. Os avisos que algum canal não recebeu
   * entram nos pendentes do primeiro ambiente (a produção): a rodada seguinte dele os tenta
   * de novo e confere, pelo estado de agora da API, se ainda valem.
   */
  private async recordNfse(nfse: NfseMonitor, { samples, at }: NfseMeasure): Promise<void> {
    const round = await nfse.record(samples, at);
    this.logger.info(round.line);
    const env = this.options.environments[0];
    if (!env) return;
    for (const [id, state] of Object.entries(round.states)) {
      this.lastRead.set(`${env}:${id}`, state);
    }
    const notifier = this.notifier?.enabled ? this.notifier : undefined;
    const deliveries = notifier?.deliveriesFor(round.events) ?? [];
    if (!notifier || deliveries.length === 0) return;
    // Antes do envio, como na rodada da SEFAZ: um reinício no meio não perde o aviso.
    await this.notices.restore(env);
    await this.notices.add(env, deliveries);
    const result = await notifier.notify(round.events, [], (channel, received) => {
      void this.notices.delivered(env, channel, received);
    });
    const sent = new Set<NotificationEventDTO>(round.events);
    await this.notices.replace(env, [
      ...this.notices.get(env).filter(({ event }) => !sent.has(event)),
      ...(result.undelivered ?? []),
    ]);
    this.logger.info(
      `Notificações da NFS-e Nacional: ${round.events.length} eventos, ` +
        `${result.sent} ok, ${result.failed} falha`
    );
    for (const failure of describeFailures(result)) {
      this.logger.error(`Notificações da NFS-e Nacional: ${failure}`);
    }
  }

  /** Executa uma única rodada para um ambiente. */
  public async runOnce(env: EnvironmentValue): Promise<void> {
    try {
      const services = await this.source.collect(env);
      // O mesmo piso da coleta do site: abaixo dele a fonte falhou, e gravar o pouco que
      // veio faria a coleta parecer em dia.
      const expected = this.source.expectedServices(env);
      if (expected === 0 && services.length === 0) {
        this.watchdog?.roundSaved(env);
        return;
      }
      const minimum = Math.max(1, Math.floor(expected * DEFAULT_MIN_COVERAGE_RATIO));
      if (services.length < minimum) {
        this.logger.error(
          `Rodada de ${env} [${this.source.name}] abaixo do piso: ${services.length} de ` +
            `${expected} serviços (mínimo ${minimum}). Nada foi gravado.`
        );
        return;
      }
      // O modo SOAP devolve todos os serviços mesmo sem ler nenhum (sem internet, certificado
      // recusado), e o piso não o barra. Basta uma leitura: alguns autorizadores falharem é normal.
      if (services.every((service) => service.state === UNREAD)) {
        this.logger.error(
          `Rodada de ${env} [${this.source.name}] sem nenhuma leitura: ${services.length} ` +
            `serviços falharam (${mostCommonError(services)}). Nada foi gravado.`
        );
        return;
      }
      if (this.stopping) return;
      this.recording = this.record(env, services);
      await this.recording;
    } catch (err) {
      this.logger.error(`Falha na rodada ${env}: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Grava a rodada lida e avisa o que mudou. */
  private async record(env: EnvironmentValue, services: ServiceStatusDTO[]): Promise<void> {
    await this.restoreLastState(env);

    // Reconstrói o estado ANTERIOR (para o diff de eventos) e detecta os serviços
    // que mudaram, tudo lendo o lastState antes de atualizá-lo.
    const prev: ServiceStatusDTO[] = [];
    const changed = services.filter((service) => {
      const key = `${env}:${service.id}`;
      const previous = this.lastState.get(key);
      // Uma falha de leitura não diz nada da SEFAZ: fica fora do diff dos avisos.
      if (previous !== undefined && service.state !== UNREAD) {
        // Reconstrói o estado anterior carregando SÓ o `state` de fato antigo;
        // os demais campos (cStat/source/latency) do snapshot atual são apenas
        // preenchimento identitário (id/uf/document não mudam para o mesmo
        // serviço). O `cStat`/`source` reais de antes não são guardados no
        // lastState, e o diff só compara `state`, então não os inventamos:
        // zeramos cStat/source para não passar valores enganosos.
        prev.push({
          ...service,
          state: (this.lastRead.get(key) ?? previous) as ServiceStatusDTO['state'],
          cStat: null,
          source: undefined,
        });
      }
      this.lastState.set(key, service.state);
      if (service.state !== UNREAD) this.lastRead.set(key, service.state);
      return previous !== undefined && previous !== service.state;
    });

    const notifier = this.notifier?.enabled ? this.notifier : undefined;
    let retry: PendingDelivery[] = [];
    let events: NotificationEventDTO[] = [];
    if (notifier) {
      await this.notices.restore(env);
      retry = this.stillPending(env);
      // O mesmo aviso pode vir dos dois lados se a API parou entre guardar o pendente e gravar
      // a rodada: fica o pendente, que sabe quais canais faltam.
      events = detectTransitions(prev, services, new Date(this.now()).toISOString()).filter(
        (e) => !retry.some(({ event }) => event.type === e.type && event.serviceId === e.serviceId)
      );
      // Antes da rodada: depois dela, o Redis já diz "fora do ar", e um reinício não veria mais
      // a mudança.
      await this.notices.replace(env, [...retry, ...notifier.deliveriesFor(events)]);
    }

    // Sem gravar, o aviso ainda sai: quem espera a queda da SEFAZ não pode depender
    // do Redis estar de pé.
    let saved = true;
    try {
      await this.store.saveSnapshot(env, services);
      this.watchdog?.roundSaved(env);
      await this.store.publishUpdates(env, changed);
      const stale = await this.store.removeStale(env, this.now() - STALE_SERVICE_MS);
      if (stale.length > 0) {
        this.logger.error(`Sem leitura há mais de 1 h, fora do painel: ${stale.join(', ')}`);
      }
    } catch (err) {
      saved = false;
      this.logger.error(
        `Falha ao gravar a rodada de ${env}: ${err instanceof Error ? err.message : err}`
      );
    }

    if (notifier && (changed.length > 0 || retry.length > 0)) {
      const result = await notifier.notify(events, retry, (channel, received) => {
        void this.notices.delivered(env, channel, received);
      });
      await this.notices.replace(env, result.undelivered ?? []);
      this.logger.info(
        `Notificações ${env}: ${events.length} eventos` +
          (retry.length > 0 ? ` e ${retry.length} da rodada anterior` : '') +
          `, ${result.sent} ok, ${result.failed} falha`
      );
      for (const failure of describeFailures(result)) {
        this.logger.error(`Notificações ${env}: ${failure}`);
      }
    }

    if (saved) {
      this.logger.info(
        `Rodada ${env} [${this.source.name}]: ${services.length} serviços, ${changed.length} mudança(s)`
      );
    }

    // Encerrando, o resumo fica para a primeira rodada depois do reinício.
    if (this.stopping) return;
    const sent = await this.digest?.sendIfDue(env, services, new Date(this.now()), (pending) =>
      this.notices.add(env, pending)
    );
    if (sent) {
      this.logger.info(`Resumo diário de ${env} enviado`);
    }
  }
}
