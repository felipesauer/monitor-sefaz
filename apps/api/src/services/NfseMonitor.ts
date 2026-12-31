import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import {
  checkNfse,
  describeNfse,
  nfseEvents,
  nfseFile,
  nfseStates,
  parseNfseWindow,
  recordNfse,
  type NfseSample,
  type NfseWindowFile,
} from '@monitor-sefaz/core';
import type { NfseStore } from '../store/NfseStore.js';

/** O que a página diz de uma API sem leitura porque o servidor não conectou a nenhuma. */
export const NFSE_NO_NETWORK_DETAIL =
  'o servidor do monitor não conectou a nenhuma das APIs: a falha é da rede dele, e não da NFS-e';

/**
 * Sem conexão com nenhuma das APIs, a rodada inteira fica sem leitura. A coleta do site
 * confere isso por uma sonda no Brasil; o self-host não chama serviço de fora, e quatro
 * servidores em dois domínios recusando a conexão ao mesmo tempo é a rede de quem mede
 * (sem internet, DNS fora, firewall). Uma API que falhou sozinha segue fora do ar.
 */
export function unreadWithoutNetwork(samples: readonly NfseSample[]): NfseSample[] {
  if (samples.length === 0 || !samples.every((s) => s.noConnection)) return [...samples];
  return samples.map((s) => ({ ...s, unread: true, detail: NFSE_NO_NETWORK_DETAIL }));
}

/** O resultado de uma rodada gravada. */
export interface NfseRound {
  /** `NFSE_DOWN` e `NFSE_RECOVERED` da rodada. */
  readonly events: NotificationEventDTO[];
  /** O estado de cada API de produção pelo `serviceId` dos avisos (`NFSe:sefin`). */
  readonly states: Record<string, 'DOWN' | 'OPERATIONAL'>;
  /** Linha de log da medição. */
  readonly line: string;
}

/**
 * A NFS-e Nacional no self-host, com a mesma medição da coleta do site (`@monitor-sefaz/core`).
 * Vale a janela da memória, para os avisos saírem também com o Redis fora; a do Redis é lida
 * uma vez, para continuar depois de um reinício, e só é regravada depois de lida, para uma
 * leitura que falhou não apagar 7 dias de medidas.
 */
export class NfseMonitor {
  private window: NfseWindowFile = parseNfseWindow(null);
  private restored = false;
  /** Para avisar uma vez por queda do Redis, e não a cada rodada. */
  private failing = false;

  constructor(
    private readonly store: NfseStore,
    private readonly logError: (message: string) => void,
    /** A medição, injetável para os testes não saírem para a rede. */
    private readonly measure: () => Promise<NfseSample[]> = () => checkNfse()
  ) {}

  /** Mede as APIs. Sem conexão com nenhuma, sai "sem leitura" e não "fora do ar". */
  public async check(): Promise<NfseSample[]> {
    return unreadWithoutNetwork(await this.measure());
  }

  /** Grava a rodada medida em `at` (ISO 8601) e diz o que mudou. */
  public async record(samples: readonly NfseSample[], at: string): Promise<NfseRound> {
    await this.restore();
    const previous = this.window;
    this.window = recordNfse(previous, at, samples);
    if (this.restored) {
      await this.attempt(() =>
        this.store.saveNfse(this.window, nfseFile(this.window, samples, at))
      );
    }
    return {
      events: nfseEvents(previous, this.window, at),
      states: nfseStates(this.window),
      line: describeNfse(samples),
    };
  }

  /** Junta a janela guardada com o que a memória mediu enquanto o Redis não respondia. */
  private async restore(): Promise<void> {
    if (this.restored) return;
    await this.attempt(async () => {
      const stored = parseNfseWindow(await this.store.getNfseWindow());
      const measured = new Set(this.window.rounds.map((r) => r.at));
      const rounds = [...stored.rounds.filter((r) => !measured.has(r.at)), ...this.window.rounds];
      rounds.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      this.window = { ...stored, rounds };
      this.restored = true;
    });
  }

  private async attempt(command: () => Promise<void>): Promise<void> {
    try {
      await command();
      this.failing = false;
    } catch (err) {
      if (!this.failing) {
        this.logError(
          'NFS-e Nacional só na memória, sem o Redis: ' +
            (err instanceof Error ? err.message : String(err))
        );
      }
      this.failing = true;
    }
  }
}
