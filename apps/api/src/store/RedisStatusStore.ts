import type { Redis } from 'ioredis';
import type {
  EnvironmentValue,
  HistoryPointDTO,
  NfseFileDTO,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { NFSE_WINDOW_MS, type NfseWindowFile } from '@monitor-sefaz/core';
import type { NfseStore } from './NfseStore.js';
import { StoreUnavailableError } from './StoreUnavailableError.js';
import { PERIOD_MS, UPDATES_CHANNEL, type HistoryPeriod, type StatusStore } from './StatusStore.js';

/**
 * Transação recusada chega como "EXECABORT, veja os erros anteriores"; o motivo (memória
 * cheia, por exemplo) está neles.
 */
function rootMessage(err: Error & { previousErrors?: Error[] }): string {
  return (err.previousErrors?.[0] ?? err).message;
}

/** Chaves por passo do SCAN: as séries de um ambiente (216) vêm em uma ou duas idas. */
const SCAN_COUNT = 1_000;

/** A janela de 7 dias da NFS-e Nacional (`NfseWindowFile`, em JSON). */
const NFSE_WINDOW_KEY = 'nfse:window';
/** O `nfse.json` da última rodada. */
const NFSE_FILE_KEY = 'nfse:file';

/**
 * Implementação de `StatusStore` e `NfseStore` sobre Redis.
 *
 * Layout de chaves:
 * - `snapshot:{env}`       HASH  field=`{id}` → JSON do `ServiceStatusDTO`
 * - `round:{env}`          STRING  hora (ms) da última rodada gravada
 * - `hist:{env}:{id}`      ZSET  score=timestamp(ms), member=JSON compacto
 * - `nfse:window`          STRING  JSON da janela de 7 dias da NFS-e Nacional
 * - `nfse:file`            STRING  JSON do `nfse.json` da última rodada
 *
 * O histórico é podado a cada escrita (`ZREMRANGEBYSCORE`) para manter apenas a
 * janela de retenção configurada.
 */
export class RedisStatusStore implements StatusStore, NfseStore {
  constructor(
    private readonly redis: Redis,
    /** Função de tempo, injetável para testes. */
    private readonly now: () => number = () => Date.now(),
    /** Janela de retenção do histórico (ms). */
    private readonly retentionMs: number = PERIOD_MS['72h']
  ) {}

  /** Executa um comando e diz que o Redis está indisponível quando ele falha. */
  private async run<T>(command: () => Promise<T>): Promise<T> {
    try {
      return await command();
    } catch (err) {
      // Sem conexão, a mensagem do ioredis fala da fila dele, e não do que aconteceu.
      const connected = this.redis.status === 'ready';
      const reason = connected && err instanceof Error ? rootMessage(err) : 'sem conexão';
      throw new StoreUnavailableError(reason, err);
    }
  }

  public async ping(): Promise<void> {
    await this.run(() => this.redis.ping());
  }

  private snapshotKey(env: EnvironmentValue): string {
    return `snapshot:${env}`;
  }

  private roundKey(env: EnvironmentValue): string {
    return `round:${env}`;
  }

  private historyKey(env: EnvironmentValue, id: string): string {
    return `hist:${env}:${id}`;
  }

  public async saveSnapshot(env: EnvironmentValue, services: ServiceStatusDTO[]): Promise<void> {
    if (services.length === 0) {
      return;
    }
    const ts = this.now();
    const cutoff = ts - this.retentionMs;
    // Transação: com o Redis recusando escritas (memória cheia, por exemplo), nada da
    // rodada entra, em vez de um pedaço dela.
    const pipeline = this.redis.multi();

    const fields: Record<string, string> = {};
    for (const service of services) {
      fields[service.id] = JSON.stringify(service);
      const point: HistoryPointDTO = {
        timestamp: new Date(ts).toISOString(),
        state: service.state,
        cStat: service.cStat,
        latencyMs: service.latencyMs,
        source: service.source,
      };
      const historyKey = this.historyKey(env, service.id);
      pipeline.zadd(historyKey, ts, JSON.stringify(point));
      pipeline.zremrangebyscore(historyKey, 0, cutoff);
      pipeline.pexpire(historyKey, this.retentionMs);
    }
    pipeline.hset(this.snapshotKey(env), fields);
    pipeline.set(this.roundKey(env), ts);
    const results = await this.run(() => pipeline.exec());
    // O `exec` resolve mesmo quando um comando falha: o erro vem no resultado dele.
    const failure = results?.find(([err]) => err)?.[0];
    if (failure) {
      throw new StoreUnavailableError(failure.message, failure);
    }
  }

  public async getSnapshot(env: EnvironmentValue): Promise<ServiceStatusDTO[]> {
    const all = await this.run(() => this.redis.hgetall(this.snapshotKey(env)));
    return Object.values(all).map((raw) => JSON.parse(raw) as ServiceStatusDTO);
  }

  public async getLastRoundAt(env: EnvironmentValue): Promise<number | null> {
    const raw = await this.run(() => this.redis.get(this.roundKey(env)));
    if (raw !== null) {
      return Number(raw);
    }
    // Snapshot gravado por uma versão sem esta chave: vale a leitura mais recente dele.
    const snapshot = await this.getSnapshot(env);
    return snapshot.length === 0 ? null : Math.max(...snapshot.map((s) => Date.parse(s.checkedAt)));
  }

  public async removeStale(env: EnvironmentValue, before: number): Promise<string[]> {
    const ids = (await this.getSnapshot(env))
      .filter((s) => Date.parse(s.checkedAt) < before)
      .map((s) => s.id);
    if (ids.length > 0) {
      await this.run(() => this.redis.hdel(this.snapshotKey(env), ...ids));
    }
    return ids;
  }

  public async getService(env: EnvironmentValue, id: string): Promise<ServiceStatusDTO | null> {
    const raw = await this.run(() => this.redis.hget(this.snapshotKey(env), id));
    return raw ? (JSON.parse(raw) as ServiceStatusDTO) : null;
  }

  public async getHistory(
    env: EnvironmentValue,
    id: string,
    period: HistoryPeriod
  ): Promise<HistoryPointDTO[]> {
    const from = this.now() - PERIOD_MS[period];
    const raws = await this.run(() =>
      this.redis.zrangebyscore(this.historyKey(env, id), from, '+inf')
    );
    return raws.map((raw) => JSON.parse(raw) as HistoryPointDTO);
  }

  public async getStoredHistory(env: EnvironmentValue): Promise<Record<string, HistoryPointDTO[]>> {
    const prefix = this.historyKey(env, '');
    // Pelas chaves, e não por uma lista de serviços: quem saiu do snapshot só existe nelas.
    // O SCAN pode repetir uma chave.
    const keys = new Set<string>();
    let cursor = '0';
    do {
      const [next, found] = await this.run(() =>
        this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', SCAN_COUNT)
      );
      for (const key of found) keys.add(key);
      cursor = next;
    } while (cursor !== '0');
    return Object.fromEntries(
      await Promise.all(
        [...keys].map(async (key) => {
          const raws = await this.run(() => this.redis.zrange(key, 0, -1));
          return [
            key.slice(prefix.length),
            raws.map((raw) => JSON.parse(raw) as HistoryPointDTO),
          ] as const;
        })
      )
    );
  }

  public async publishUpdates(env: EnvironmentValue, changed: ServiceStatusDTO[]): Promise<void> {
    if (changed.length === 0) {
      return;
    }
    const message = JSON.stringify({ environment: env, services: changed });
    await this.run(() => this.redis.publish(UPDATES_CHANNEL, message));
  }

  public async getNfseWindow(): Promise<unknown> {
    const raw = await this.run(() => this.redis.get(NFSE_WINDOW_KEY));
    return raw === null ? null : (JSON.parse(raw) as unknown);
  }

  /**
   * As duas chaves expiram com a janela: uma instalação que parou de medir não segue
   * servindo uma leitura de mais de 7 dias como se fosse a de agora.
   */
  public async saveNfse(window: NfseWindowFile, file: NfseFileDTO): Promise<void> {
    const results = await this.run(() =>
      this.redis
        .multi()
        .set(NFSE_WINDOW_KEY, JSON.stringify(window), 'PX', NFSE_WINDOW_MS)
        .set(NFSE_FILE_KEY, JSON.stringify(file), 'PX', NFSE_WINDOW_MS)
        .exec()
    );
    const failure = results?.find(([err]) => err)?.[0];
    if (failure) {
      throw new StoreUnavailableError(failure.message, failure);
    }
  }

  public async getNfseFile(): Promise<NfseFileDTO | null> {
    const raw = await this.run(() => this.redis.get(NFSE_FILE_KEY));
    return raw === null ? null : (JSON.parse(raw) as NfseFileDTO);
  }
}
