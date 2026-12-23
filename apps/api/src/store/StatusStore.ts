import type {
  EnvironmentValue,
  HistoryPeriod,
  HistoryPointDTO,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';

// HistoryPeriod vem de @monitor-sefaz/contracts (fonte única) para não divergir
// das janelas suportadas.
export type { HistoryPeriod };

/**
 * Persistência do estado de monitoramento. Abstrai o Redis para que a camada
 * HTTP e o scheduler não conheçam detalhes de armazenamento (DIP): e para
 * permitir trocar por outra implementação no futuro.
 */
export interface StatusStore {
  /** Confere se o armazenamento responde. Rejeita com `StoreUnavailableError` se não. */
  ping(): Promise<void>;
  /** Grava o snapshot atual de um conjunto de serviços e empurra o histórico. */
  saveSnapshot(env: EnvironmentValue, services: ServiceStatusDTO[]): Promise<void>;
  /** Lê o snapshot atual de um ambiente (vazio se ainda não houver rodada). */
  getSnapshot(env: EnvironmentValue): Promise<ServiceStatusDTO[]>;
  /** Hora (ms) da última rodada gravada, `null` se ainda não houver nenhuma. */
  getLastRoundAt(env: EnvironmentValue): Promise<number | null>;
  /**
   * Tira do snapshot os serviços sem leitura desde `before` (ms) e devolve os ids deles.
   * O histórico fica, até sair da retenção.
   */
  removeStale(env: EnvironmentValue, before: number): Promise<string[]>;
  /** Lê o status atual de um serviço específico. */
  getService(env: EnvironmentValue, id: string): Promise<ServiceStatusDTO | null>;
  /** Lê a série temporal curta de um serviço dentro de um período. */
  getHistory(env: EnvironmentValue, id: string, period: HistoryPeriod): Promise<HistoryPointDTO[]>;
  /**
   * Lê toda a série guardada de cada serviço do ambiente, por id, inclusive dos que já
   * saíram do snapshot. Vai até onde a retenção alcança, e não só até um período.
   */
  getStoredHistory(env: EnvironmentValue): Promise<Record<string, HistoryPointDTO[]>>;
  /** Publica os serviços que mudaram de estado (para fan-out em tempo real). */
  publishUpdates(env: EnvironmentValue, changed: ServiceStatusDTO[]): Promise<void>;
}

/** Milissegundos correspondentes a cada período de histórico (definidos no contracts). */
export { PERIOD_MS } from '@monitor-sefaz/contracts';

/** Nome do canal Redis de atualizações de status. */
export const UPDATES_CHANNEL = 'monitor-sefaz:status-updates';
