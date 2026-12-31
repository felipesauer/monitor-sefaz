import type { NfseFileDTO } from '@monitor-sefaz/contracts';
import {
  checkNfse,
  NFSE_APIS,
  type NfseProbeResult,
  type NfseSample,
  type NfseWindowFile,
} from '@monitor-sefaz/core';
import type { NfseStore } from '../../src/store/NfseStore.js';

/** O servidor do monitor sem rota para a API: nem a conexão TCP abre. */
export const NO_ROUTE: NfseProbeResult = {
  httpStatus: null,
  handshakeMs: null,
  responseMs: null,
  error: 'getaddrinfo EAI_AGAIN sefin.nfse.gov.br',
  connected: false,
};

/** A API respondeu a página de documentação. */
export const FINE: NfseProbeResult = {
  httpStatus: 200,
  handshakeMs: 90,
  responseMs: 250,
  connected: true,
};

/** A API respondeu com erro do servidor: está fora do ar. */
export const BROKEN: NfseProbeResult = { ...FINE, httpStatus: 503 };

/** Uma medição sem rede: cada API responde o que `answer` dá para a URL dela. */
export function measuring(answer: (url: string) => NfseProbeResult): () => Promise<NfseSample[]> {
  return () => checkNfse(NFSE_APIS, async (url) => answer(url));
}

/** Só a Sefin Nacional de produção. */
export const isSefin = (url: string): boolean => url.includes('//sefin.nfse.gov.br');

/** O `NfseStore` na memória, com o que foi gravado à vista. */
export function memoryNfseStore(): NfseStore & {
  window: unknown;
  file: NfseFileDTO | null;
  saves: number;
} {
  return {
    window: null,
    file: null,
    saves: 0,
    async getNfseWindow() {
      return this.window;
    },
    async saveNfse(window: NfseWindowFile, file: NfseFileDTO) {
      this.window = JSON.parse(JSON.stringify(window)) as unknown;
      this.file = JSON.parse(JSON.stringify(file)) as NfseFileDTO;
      this.saves += 1;
    },
    async getNfseFile() {
      return this.file;
    },
  };
}
