import type { NfseFileDTO } from '@monitor-sefaz/contracts';
import type { NfseWindowFile } from '@monitor-sefaz/core';

/**
 * Persistência da NFS-e Nacional no self-host: a janela de 7 dias, de onde saem as
 * quedas e os avisos, e o `nfse.json` da última rodada, que o site lê. A NFS-e é uma
 * só para o país, então não há ambiente na chave.
 */
export interface NfseStore {
  /** A janela guardada, crua (quem lê a confere com `parseNfseWindow`), ou `null`. */
  getNfseWindow(): Promise<unknown>;
  /** Grava a janela e o arquivo da rodada juntos. */
  saveNfse(window: NfseWindowFile, file: NfseFileDTO): Promise<void>;
  /** O arquivo da última rodada, ou `null` antes da primeira. */
  getNfseFile(): Promise<NfseFileDTO | null>;
}
